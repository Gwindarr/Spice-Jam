// Thumpers: planting, pulsing and pick-up.
import * as THREE from "three";
import { CONFIG, randomRange } from "../config.js";
import { emitNoiseImpulse } from "./noise.js";
import { glider, mp, state } from "../state.js";
import { getSurfaceType, isInsideWorldBounds, sampleGroundHeight } from "../world/arrakis/terrain.js";
import { broadcastWormRadio } from "./worm.js";

let camera, controls, flight, player, raptorWeapons, rng, sfx, thumper;
export function configureThumper(dependencies) {
  ({ camera, controls, flight, player, raptorWeapons, rng, sfx, thumper } = dependencies);
}

const tempThumperPlacement = new THREE.Vector3();
const tempThumperDirection = new THREE.Vector3();

export function getThumperHotspot() {
  if (!thumper.active) return null;
  const strength = WormAttraction.thumperStrength(thumper.signal);
  return {
    position: thumper.group.position.clone(),
    signLevel: strength,
    strength,
    dropped: thumper.dropped,
    source: "thumper",
  };
}

function emitNetworkThumperHotspot(planted) {
  if (!mp.connected || !thumper.active) return;
  const { x, z } = thumper.group.position;
  const pulse = { kind: "thumper", x, z, strength: CONFIG.thumperPulseStrength };
  if (!planted) return mp.emit("noiseHotspot", pulse);
  const started = performance.now();
  mp.socket.timeout(4000).emit("noiseHotspot", pulse, (err, seconds) => {
    if (err || !thumper.active || thumper.group.position.x !== x || thumper.group.position.z !== z) return;
    if (seconds == null) {
      setThumperActive(false);
      broadcastWormRadio("Cannot place thumper here.");
      return;
    }
    thumper.timer = Math.max(0, seconds - (performance.now() - started) / 1000);
  });
}

// 1 beside the thumper, easing down to 0 at the edge of its hearing range.
function thumperLoudness() {
  const near = CONFIG.thumperFullVolumeRadius;
  const distance = player.position.distanceTo(thumper.group.position);
  const fade = (distance - near) / (CONFIG.thumperHearingRadius - near);
  return (1 - THREE.MathUtils.clamp(fade, 0, 1)) ** 2;
}

function triggerThumperPulse(resetAge = true) {
  if (resetAge) thumper.pulseAge = 0;
  thumper.signal = 1;
  thumper.flash = 1;
  sfx.thumperPulse.play({
    volumeMultiplier: (resetAge ? 1 : 0.9) * thumperLoudness(),
  });
  emitNetworkThumperHotspot(resetAge && !thumper.dropped);
}

export function setThumperActive(active) {
  thumper.active = active;
  thumper.group.visible = active;
  if (!active) {
    thumper.timer = 0;
    thumper.signal = 0;
    thumper.flash = 0;
    thumper.pulseAge = 0;
  }
}

function findThumperPlacement(out = tempThumperPlacement) {
  camera.getWorldDirection(tempThumperDirection);
  tempThumperDirection.y = 0;
  if (tempThumperDirection.lengthSq() < 0.0001) {
    tempThumperDirection.set(0, 0, 1);
  } else {
    tempThumperDirection.normalize();
  }

  const distances = [3.5, 6.5, 9.5, CONFIG.thumperDeployReach];
  for (const distance of distances) {
    const x = player.position.x + (tempThumperDirection.x * distance);
    const z = player.position.z + (tempThumperDirection.z * distance);
    if (!isInsideWorldBounds(x, z, 12)) continue;
    if (getSurfaceType(x, z) !== "sand") continue;
    out.set(x, sampleGroundHeight(x, z), z);
    return out;
  }

  if (state.surfaceType === "sand") {
    out.set(
      player.position.x,
      sampleGroundHeight(player.position.x, player.position.z),
      player.position.z
    );
    return out;
  }

  return null;
}

// Stands the thumper up at a point on the sand and starts it.
export function plantThumper(position, { dropped = false } = {}) {
  thumper.group.position.copy(position);
  thumper.group.rotation.y = randomRange(0, Math.PI * 2, rng);
  // Online, the server knows which territory is still cooling down.
  thumper.timer = !mp.connected && !dropped
    ? WormPursuit.plantedDuration(state.wormCooldown) : CONFIG.thumperDuration;
  thumper.dropped = dropped;
  setThumperActive(true);
  triggerThumperPulse();
}

export function tryDeployThumper() {
  if (flight.piloting) return raptorWeapons.dropThumper(); // from the air it is dropped
  if (glider.active || state.paused || !controls.isLocked || state.wormPhase !== "idle") return false;

  if (mp.connected && thumper.active) {
    broadcastWormRadio("Thumper already pulsing.");
    return false;
  }
  const placement = findThumperPlacement();
  if (!placement) {
    broadcastWormRadio(
      state.surfaceType === "sand"
        ? "Thumper needs open sand ahead."
        : "No sand ahead. Thumpers deploy onto open sand."
    );
    return false;
  }

  plantThumper(placement);
  emitNoiseImpulse(0.06);
  return true;
}

export function createThumper(scene) {
  const group = new THREE.Group();
  group.visible = false;
  const setShadow = (mesh) => {
    mesh.castShadow = CONFIG.shadowEnabled;
    mesh.receiveShadow = CONFIG.shadowEnabled;
    return mesh;
  };

  const pulseOuter = new THREE.Mesh(
    new THREE.RingGeometry(0.86, 1, 48),
    new THREE.MeshBasicMaterial({
      color: 0xffcf70,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  pulseOuter.rotation.x = -Math.PI / 2;
  pulseOuter.position.y = 0.09;
  group.add(pulseOuter);

  const pulseInner = new THREE.Mesh(
    new THREE.RingGeometry(0.8, 1, 36),
    new THREE.MeshBasicMaterial({
      color: 0xf08c2c,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  pulseInner.rotation.x = -Math.PI / 2;
  pulseInner.position.y = 0.12;
  group.add(pulseInner);

  const bodyMaterial = new THREE.MeshStandardMaterial({
    color: 0x5a422f,
    roughness: 0.88,
    metalness: 0.12,
    flatShading: true,
  });
  const braceMaterial = new THREE.MeshStandardMaterial({
    color: 0x917a58,
    roughness: 0.64,
    metalness: 0.2,
    flatShading: true,
  });
  const trimMaterial = new THREE.MeshStandardMaterial({
    color: 0xb09766,
    roughness: 0.52,
    metalness: 0.24,
    flatShading: true,
  });
  const glowMaterial = new THREE.MeshBasicMaterial({
    color: 0xffe09a,
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
  });

  const base = setShadow(new THREE.Mesh(
    new THREE.CylinderGeometry(0.9, 1.06, 0.56, 10),
    bodyMaterial
  ));
  base.position.y = 0.34;
  group.add(base);

  const baseRing = setShadow(new THREE.Mesh(
    new THREE.TorusGeometry(0.82, 0.06, 8, 20),
    trimMaterial
  ));
  baseRing.position.y = 0.63;
  baseRing.rotation.x = Math.PI / 2;
  group.add(baseRing);

  const body = new THREE.Group();
  body.position.y = 0;
  group.add(body);

  const column = setShadow(new THREE.Mesh(
    new THREE.CylinderGeometry(0.56, 0.68, 2.22, 10),
    braceMaterial
  ));
  column.position.y = 1.56;
  body.add(column);

  const midBandGeometry = new THREE.TorusGeometry(0.56, 0.032, 6, 16);
  for (let i = 0; i < 3; i += 1) {
    const band = setShadow(new THREE.Mesh(midBandGeometry, trimMaterial));
    band.position.y = 0.9 + (i * 0.62);
    band.rotation.x = Math.PI / 2;
    body.add(band);
  }

  const collar = setShadow(new THREE.Mesh(
    new THREE.CylinderGeometry(0.7, 0.8, 0.32, 10),
    bodyMaterial
  ));
  collar.position.y = 2.72;
  body.add(collar);

  const mastLower = setShadow(new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.09, 1.48, 8),
    braceMaterial
  ));
  mastLower.position.y = 3.68;
  body.add(mastLower);

  const mastUpper = setShadow(new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.06, 0.96, 8),
    trimMaterial
  ));
  mastUpper.position.y = 4.8;
  body.add(mastUpper);

  const emitter = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 10, 10),
    glowMaterial
  );
  emitter.position.y = 5.06;
  body.add(emitter);

  const emitterHalo = new THREE.Mesh(
    new THREE.SphereGeometry(0.48, 12, 12),
    new THREE.MeshBasicMaterial({
      color: 0xffd172,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
    })
  );
  emitterHalo.position.copy(emitter.position);
  body.add(emitterHalo);

  const legGeometry = new THREE.BoxGeometry(0.2, 1.6, 0.34);
  for (let i = 0; i < 3; i += 1) {
    const angle = (i / 3) * Math.PI * 2;
    const leg = setShadow(new THREE.Mesh(legGeometry, bodyMaterial));
    leg.position.set(Math.cos(angle) * 0.68, 0.82, Math.sin(angle) * 0.68);
    leg.rotation.z = 0.26;
    leg.rotation.y = angle;
    group.add(leg);

    const foot = setShadow(new THREE.Mesh(
      new THREE.BoxGeometry(0.3, 0.16, 0.44),
      braceMaterial
    ));
    foot.position.set(Math.cos(angle) * 1.04, 0.06, Math.sin(angle) * 1.04);
    foot.rotation.y = angle;
    group.add(foot);
  }

  const finGeometry = new THREE.BoxGeometry(0.14, 0.88, 0.62);
  for (let i = 0; i < 3; i += 1) {
    const angle = (i / 3) * Math.PI * 2;
    const fin = setShadow(new THREE.Mesh(finGeometry, braceMaterial));
    fin.position.set(Math.cos(angle) * 0.72, 2.1, Math.sin(angle) * 0.72);
    fin.rotation.y = angle;
    body.add(fin);
  }

  const cageRing = setShadow(new THREE.Mesh(
    new THREE.TorusGeometry(0.24, 0.016, 6, 14),
    trimMaterial
  ));
  cageRing.position.y = 4.84;
  cageRing.rotation.x = Math.PI / 2;
  body.add(cageRing);

  for (let i = 0; i < 3; i += 1) {
    const angle = (i / 3) * Math.PI * 2;
    const strut = setShadow(new THREE.Mesh(
      new THREE.BoxGeometry(0.032, 0.42, 0.032),
      trimMaterial
    ));
    strut.position.set(Math.cos(angle) * 0.2, 4.94, Math.sin(angle) * 0.2);
    body.add(strut);
  }

  scene.add(group);
  return {
    group,
    pulseOuter,
    pulseInner,
    body,
    emitter,
    emitterHalo,
    active: false,
    timer: 0,
    pulseAge: 0,
    signal: 0,
    flash: 0,
  };
}

export function updateThumper(delta) {
  if (!thumper.active) return;

  thumper.timer = Math.max(0, thumper.timer - delta);
  thumper.pulseAge += delta;

  if (thumper.pulseAge >= CONFIG.thumperPulseInterval) {
    thumper.pulseAge %= CONFIG.thumperPulseInterval;
    triggerThumperPulse(false);
  }

  thumper.signal = THREE.MathUtils.damp(thumper.signal, 0, CONFIG.thumperSignalDecayRate, delta);
  thumper.flash = THREE.MathUtils.damp(thumper.flash, 0, 7.5, delta);

  const pulseProgress = THREE.MathUtils.clamp(thumper.pulseAge / CONFIG.thumperPulseInterval, 0, 1);
  const wave = 1 - pulseProgress;
  const pulseRadius = CONFIG.wormWarningRadius * 0.56;

  thumper.body.rotation.y += delta * 1.2;
  thumper.emitter.position.y = 4.92 + (Math.sin((state.elapsed * 9) + (thumper.group.position.x * 0.02)) * 0.08);
  thumper.emitter.material.opacity = 0.34 + (thumper.flash * 0.46);
  thumper.emitterHalo.position.copy(thumper.emitter.position);
  thumper.emitterHalo.scale.setScalar(0.9 + (thumper.flash * 1.15));
  thumper.emitterHalo.material.opacity = 0.06 + (thumper.flash * 0.18);

  thumper.pulseOuter.material.opacity = wave * 0.28;
  thumper.pulseOuter.scale.setScalar(2 + (pulseProgress * pulseRadius));
  thumper.pulseInner.material.opacity = wave * 0.38;
  thumper.pulseInner.scale.setScalar(1.2 + (pulseProgress * pulseRadius * 0.78));
  thumper.pulseInner.rotation.z += delta * 0.9;

  if (thumper.timer === 0) {
    setThumperActive(false);
  }
}
