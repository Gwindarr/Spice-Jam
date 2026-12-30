// Dust, footprints, blowing sand, wind and the worm's wake.
import * as THREE from "three";
import { foldGlider } from "./glider.js";
import { applyGliderPose } from "./glider-model.js";
import { createRidgeSand } from "./ridge-sand.js";
import { IS_MOBILE } from "./config.js";
import {
  blowingSand, camera, climbing, dustFX, flight, footprints, player, sandMaterial, scene, sun, terrain, wormBody, wormHazard,
} from "./main.js";
import { climbState, getClimbStyle, isHolstered } from "./movement.js";
import { solveFigure } from "./arms.js";
import { animateStride, applyClimbPose, applyHolster } from "./player-model.js";
import { glider, mp, remotePlayers, state, worm, wormRide } from "./state.js";
import { getSurfaceType, isInsideWorldBounds, sampleGroundHeight } from "./terrain.js";
import { updateRidePose } from "./worm-ride.js";
import { getDisplayedWormPhase, getDisplayedWormState } from "./worm.js";

const tempWakePoint = new THREE.Vector3();
// Keep the last visible trajectory briefly when the rider lifts away.
// Only the mesh and spray coast. The ride ends as soon as the pilot jumps.
const coastPosition = new THREE.Vector3();
const coastVelocity = new THREE.Vector3();
const departingBody = { position: coastPosition, velocity: coastVelocity };
let coastLeft = 0;
// Prevailing wind: sand veils, crest spray, cloak sway and dust all move this way.
const WIND = new THREE.Vector2(0.92, 0.39).normalize();
const dustDevils = [];
const tempGroundNormal = new THREE.Vector3();
const tempSunDir = new THREE.Vector3();
let windGust = 0.6;
let updateRidgeSand;
const dustTint = new THREE.Color();
const SAND_DUST_COLOR = new THREE.Color(0xe6cda4);
let windDustTimer = 0;
let wasGrounded = true;
let lastAirVy = 0;

function sampleSandNormal(x, z, out) {
  return out.set(
    sampleGroundHeight(x - 0.6, z) - sampleGroundHeight(x + 0.6, z),
    1.2,
    sampleGroundHeight(x, z - 0.6) - sampleGroundHeight(x, z + 0.6)
  ).normalize();
}

function emitBootPuff(x, y, z, vx, vz, strength = 1) {
  dustFX.emit(
    x + ((Math.random() - 0.5) * 0.35),
    y + 0.14 + (Math.random() * 0.12),
    z + ((Math.random() - 0.5) * 0.35),
    (-vx * 0.09) + (WIND.x * (1.2 + (Math.random() * 1.4))),
    0.55 + (Math.random() * 0.65 * strength),
    (-vz * 0.09) + (WIND.y * (1.2 + (Math.random() * 1.4))),
    {
      size: 0.75 * strength,
      grow: (2.2 + (Math.random() * 1.3)) * strength,
      life: 0.85 + (Math.random() * 0.55),
      alpha: Math.min(0.32, 0.2 * strength),
      drag: 2.3,
      gravity: 0.6,
    }
  );
}

// solveLegs puts the right boot under the hip at 0, the left at π.
// Sample that boot after the pose is solved, including during a turn.
function stampBoot(figure, index, vx, vz, impact = 0) {
  const { foot, side } = figure.userData.legRig.legs[index];
  const hx = Math.sin(figure.rotation.y), hz = Math.cos(figure.rotation.y);
  const across = foot.position.x;
  const along = foot.position.z + 0.13; // sole centre is ahead of the ankle
  const x = figure.position.x + hz * across + hx * along;
  const z = figure.position.z - hx * across + hz * along;
  if (getSurfaceType(x, z) !== "sand") return;
  const y = sampleGroundHeight(x, z);
  const speed = Math.hypot(vx, vz);
  const depth = impact ? 1.18 * impact : THREE.MathUtils.clamp(0.72 + speed * 0.018, 0.75, 1.08);
  footprints.add(x, y, z, sampleSandNormal(x, z, tempGroundNormal), hx, hz, side, depth);
  if (impact || speed > 3.5) {
    const puff = impact ? 1.15 * impact : THREE.MathUtils.clamp(speed / 15, 0.55, 1.25);
    emitBootPuff(x, y, z, vx, vz, puff);
    if (impact) emitBootPuff(x, y, z, vx, vz, puff);
  }
}

export function updateDesertFX(delta) {
  // Dust takes its brightness from the sun so clouds dim at dusk and go dark at night.
  const lightLevel = THREE.MathUtils.clamp(0.1 + (sun.intensity * 0.62), 0.1, 1);
  tempSunDir.copy(sun.position).sub(sun.target.position).normalize();
  dustTint.copy(SAND_DUST_COLOR).lerp(sun.color, 0.25).multiplyScalar(lightLevel);
  dustFX.material.uniforms.uColor.value.copy(dustTint);
  dustFX.material.uniforms.uShade.value.copy(dustTint).multiplyScalar(0.6);

  // Wind comes in gusts: a slow swell with a faster flutter on top.
  const t = state.elapsed;
  windGust = THREE.MathUtils.clamp(
    0.55 + (0.35 * Math.sin(t * 0.21)) + (0.2 * Math.sin((t * 0.67) + 1.3)), 0.12, 1
  );
  // A storm overhead drives the sand far harder than any ordinary gust.
  windGust += 1.5 * (state.stormLocal || 0);
  const sandUniforms = sandMaterial.userData.uniforms;
  sandUniforms.uTime.value = t % 3600;
  sandUniforms.uWind.value.copy(WIND);
  sandUniforms.uGust.value = windGust;
  if (glider.enabled) {
    updateRidgeSand ??= createRidgeSand(scene, dustFX.material, terrain, WIND, IS_MOBILE);
    updateRidgeSand(player.position, camera.position, windGust, delta);
  }

  // The worm under way: plates arc out of the sand and throw dust where they cut it.
  const wormState = getDisplayedWormState();
  const wormPhase = mp.connected ? getDisplayedWormPhase() : state.wormPhase;
  const travelling = wormPhase === "idle"
    && (wormState === "inbound" || wormState === "hunting" || wormState === "retreat" || wormState === "ridden");
  let body = worm;
  if (wormRide.active && glider.enabled) {
    coastPosition.copy(worm.position);
    coastVelocity.copy(worm.velocity);
    coastLeft = 1.35;
  } else if ((!glider.active && !glider.wormLeap) || travelling) {
    coastLeft = 0;
  }
  const departing = (glider.active || glider.wormLeap) && coastLeft > 0;
  if (departing) {
    coastLeft -= delta;
    const x = coastPosition.x + coastVelocity.x * delta;
    const z = coastPosition.z + coastVelocity.z * delta;
    if (!isInsideWorldBounds(x, z, 10) || getSurfaceType(x, z) === "rock") {
      coastLeft = Math.min(coastLeft, 0.45);
      coastVelocity.set(0, 0, 0);
    }
    coastPosition.addScaledVector(coastVelocity, delta);
    body = departingBody;
  }
  const visible = travelling || (departing && coastLeft > 0.45);
  const cuts = wormBody.update(delta, body.position, body.velocity, visible,
    wormRide.canMount || wormRide.chase > 0);
  const wormSpeed = Math.hypot(body.velocity.x, body.velocity.z);
  for (const cut of cuts) {
    if (Math.random() > delta * (6 + (wormSpeed * 0.22))) continue;
    const side = Math.random() < 0.5 ? -1 : 1;
    const sideX = -wormBody.heading.z * side;
    const sideZ = wormBody.heading.x * side;
    const reach = cut.girth * (0.7 + (Math.random() * 0.5));
    dustFX.emit(
      cut.x + (sideX * reach), cut.y + 0.5 + (Math.random() * cut.girth * 0.5 * cut.exposure), cut.z + (sideZ * reach),
      (sideX * (5 + (Math.random() * 9))) + (body.velocity.x * 0.25),
      4 + (Math.random() * 9),
      (sideZ * (5 + (Math.random() * 9))) + (body.velocity.z * 0.25),
      { size: 7 + (Math.random() * 6), grow: 22 + (Math.random() * 16), life: 2.6 + (Math.random() * 1.8), alpha: 0.34, drag: 0.9, gravity: 1.2 }
    );
  }

  // Bow wave: at speed the head ploughs a sheet of sand off both flanks, heavier with a rider driving it.
  if (visible && wormBody.surfaced > 0.5 && wormSpeed > 8) {
    const drive = wormState === "ridden" ? 1.5 : 1;
    const count = Math.min(10, Math.floor((wormSpeed * 0.8 * drive * delta) + Math.random()));
    wormBody.riderPoint(tempWakePoint);
    const hx = wormBody.heading.x;
    const hz = wormBody.heading.z;
    for (let i = 0; i < count; i += 1) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const sx = -hz * side;
      const sz = hx * side;
      const along = -18 + (Math.random() * 48);
      const out = (GameTuning.wormBodyRadius * 0.86) + (Math.random() * 12);
      const x = tempWakePoint.x + (hx * along) + (sx * out);
      const z = tempWakePoint.z + (hz * along) + (sz * out);
      const push = 10 + (Math.random() * 14);
      dustFX.emit(
        x, sampleGroundHeight(x, z) + 0.4 + (Math.random() * 2), z,
        (sx * push) + (body.velocity.x * 0.32), 9 + (Math.random() * 13), (sz * push) + (body.velocity.z * 0.32),
        { size: 9 + (Math.random() * 7), grow: 34 + (Math.random() * 22), life: 2.8 + (Math.random() * 1.8), alpha: 0.4, drag: 1.0, gravity: 3.2 }
      );
    }
  }

  // Breach: sand thrown up around the hole, driven by the same value the old dust cone used.
  if (wormHazard.group.visible) {
    const intensity = wormHazard.dust.material.opacity;
    const holeRadius = Math.max(8, wormHazard.holeDisk.scale.x);
    const count = Math.min(14, Math.floor((intensity * 190 * delta) + Math.random()));
    const origin = wormHazard.group.position;
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const radius = holeRadius * (0.72 + (Math.random() * 0.4));
      const out = 4 + (Math.random() * 14);
      dustFX.emit(
        origin.x + (Math.cos(angle) * radius), origin.y + 0.5 + (Math.random() * 3), origin.z + (Math.sin(angle) * radius),
        Math.cos(angle) * out, 12 + (Math.random() * 30 * (0.4 + intensity)), Math.sin(angle) * out,
        { size: 8 + (Math.random() * 8), grow: 26 + (Math.random() * 22), life: 2.4 + (Math.random() * 2.2), alpha: 0.2 + (intensity * 0.4), drag: 1.1, gravity: 5 }
      );
    }
  }

  // Local player stride, dynamic cloak/scarf sway, and sand footfalls.
  const velocity = player.userData.velocity;
  const groundSpeed = Math.hypot(velocity.x, velocity.z);
  const grounded = Boolean(player.userData.grounded);
  const previousStep = Math.floor(player.userData.stride / Math.PI);
  animateStride(player, groundSpeed, grounded, delta, {
    windX: WIND.x,
    windZ: WIND.y,
    gust: windGust,
    vx: velocity.x,
    vy: velocity.y,
    vz: velocity.z,
  });
  updateRidePose(delta);
  applyClimbPose(player, climbing.state.mode === "hands", climbState.rate, delta);
  applyHolster(player, isHolstered(), state.equippedWeapon, state.launcher.kind);
  solveFigure(player, glider);
  glider.enabled = getClimbStyle() === "hands";
  if (!glider.enabled && glider.active) foldGlider();
  applyGliderPose(player, glider, delta);

  // A close camera can hide the player while the boots are still on sand.
  const canPrintLocal = !flight.piloting
    && grounded
    && state.surfaceType === "sand"
    && climbing.state.mode === "none"
    && !wormRide.active;

  if (!grounded) {
    lastAirVy = Math.min(lastAirVy, velocity.y);
  } else {
    const step = Math.floor(player.userData.stride / Math.PI);
    if (canPrintLocal && !wasGrounded && lastAirVy < -3.5) {
      // The landing replaces the next footfall on this frame.
      const impact = THREE.MathUtils.clamp(-lastAirVy / 14, 0.7, 1.35);
      stampBoot(player, 0, velocity.x, velocity.z, impact);
      stampBoot(player, 1, velocity.x, velocity.z, impact);
    } else if (canPrintLocal && step !== previousStep) {
      stampBoot(player, step % 2, velocity.x, velocity.z);
    }
    lastAirVy = 0;
  }
  wasGrounded = grounded;

  // Other Fremen wear the folded frame, and their wings open when the server says they glide.
  for (const rp of remotePlayers.values()) {
    const wing = rp.wing ??= { enabled: false, active: false, age: 0, spread: 0, bank: 0, pitch: 0, ridgeLift: 0, yaw: 0 };
    wing.enabled = rp.data.team === "fremen" && rp.mesh.visible && !rp.data.vehicle;
    wing.active = wing.enabled && Boolean(rp.data.gliding);
    wing.age = wing.active ? wing.age + delta : 0;
    wing.spread = THREE.MathUtils.smoothstep(wing.age, 0, 0.38);
    // Lean into the turn they are making.
    const turn = Math.atan2(Math.sin(rp.mesh.rotation.y - wing.yaw), Math.cos(rp.mesh.rotation.y - wing.yaw));
    wing.yaw = rp.mesh.rotation.y;
    const lean = wing.active && delta > 0 ? THREE.MathUtils.clamp(-turn / delta * 0.5, -0.62, 0.62) : 0;
    wing.bank = THREE.MathUtils.damp(wing.bank, lean, 4, delta);
    applyGliderPose(rp.mesh, wing, delta);
  }

  // Remote poses advance during the network update. Track their last
  // observed step even out of view so a returning player leaves no ghost print.
  for (const rp of remotePlayers.values()) {
    const { mesh, data } = rp;
    const step = Math.floor(mesh.userData.stride / Math.PI);
    const previous = rp.lastFootstep;
    rp.lastFootstep = step;
    if (previous === undefined || previous === step || !mesh.visible || data.climbing ||
        data.vehicle || wormRide.riderId === data.id || rp.walkSpeed <= 2) continue;
    const { x, y, z } = mesh.position;
    if (Math.hypot(x - camera.position.x, z - camera.position.z) > 130 ||
        Math.abs(y - sampleGroundHeight(x, z)) > 1.1) continue;
    stampBoot(mesh, step % 2, Math.sin(mesh.rotation.y) * rp.walkSpeed, Math.cos(mesh.rotation.y) * rp.walkSpeed);
  }

  // Sand lifting off the ground around the camera. A point that stands above the
  // ground just upwind and downwind is a crest, and crests throw long streamers.
  windDustTimer -= delta;
  if (windDustTimer <= 0) {
    windDustTimer = (IS_MOBILE ? 0.1 : 0.035) / (0.4 + windGust);
    const angle = Math.random() * Math.PI * 2;
    const distance = 14 + (Math.random() * 150);
    const x = camera.position.x + (Math.cos(angle) * distance);
    const z = camera.position.z + (Math.sin(angle) * distance);
    if (getSurfaceType(x, z) === "sand") {
      const ground = sampleGroundHeight(x, z);
      const upwind = sampleGroundHeight(x - (WIND.x * 9), z - (WIND.y * 9));
      const downwind = sampleGroundHeight(x + (WIND.x * 9), z + (WIND.y * 9));
      const crest = ground > upwind + 0.5 && ground > downwind + 1.1;
      const speed = (crest ? 15 : 8) + (Math.random() * 7 * windGust);
      dustFX.emit(
        x, ground + 0.3 + (Math.random() * (crest ? 0.6 : 1.2)), z,
        WIND.x * speed, crest ? 1.6 + Math.random() : 0.4 + (Math.random() * 0.8), WIND.y * speed,
        crest
          ? { size: 2.2, grow: 12 + (Math.random() * 8), life: 2.4 + (Math.random() * 1.6), alpha: 0.2 * windGust, drag: 0.35, gravity: 0.9 }
          : { size: 3 + (Math.random() * 3), grow: 9 + (Math.random() * 8), life: 3 + (Math.random() * 2.5), alpha: 0.1, drag: 0.15 }
      );
    }
  }

  // Dust devils: slow spinning columns that wander the open sand by day.
  const devilsWanted = sun.intensity > 0.8 ? (IS_MOBILE ? 1 : 2) : 0;
  if (dustDevils.length < devilsWanted && Math.random() < delta * 0.12) {
    const angle = Math.random() * Math.PI * 2;
    const distance = 110 + (Math.random() * 160);
    const x = camera.position.x + (Math.cos(angle) * distance);
    const z = camera.position.z + (Math.sin(angle) * distance);
    if (getSurfaceType(x, z) === "sand") {
      dustDevils.push({ x, z, age: 0, life: 22 + (Math.random() * 20), spin: Math.random() * 6, height: 26 + (Math.random() * 22), turn: Math.random() * 6 });
    }
  }
  for (let i = dustDevils.length - 1; i >= 0; i -= 1) {
    const devil = dustDevils[i];
    devil.age += delta;
    devil.turn += delta * 0.4;
    devil.x += ((WIND.x * 5) + (Math.cos(devil.turn) * 4)) * delta;
    devil.z += ((WIND.y * 5) + (Math.sin(devil.turn) * 4)) * delta;
    const strength = Math.min(1, devil.age / 3) * Math.min(1, (devil.life - devil.age) / 4);
    const far = Math.hypot(devil.x - camera.position.x, devil.z - camera.position.z) > 420;
    if (devil.age >= devil.life || far || getSurfaceType(devil.x, devil.z) !== "sand") {
      dustDevils.splice(i, 1);
      continue;
    }
    const ground = sampleGroundHeight(devil.x, devil.z);
    const puffs = Math.floor((delta * 70 * strength) + Math.random());
    for (let n = 0; n < puffs; n += 1) {
      const rise = Math.random();
      const height = rise * rise * devil.height;
      const radius = 1.2 + (height * 0.2);
      devil.spin += 0.9;
      const lean = Math.sin((height * 0.12) + (devil.age * 1.3)) * (1 + (height * 0.08));
      const px = devil.x + (Math.cos(devil.spin) * radius) + (WIND.x * lean);
      const pz = devil.z + (Math.sin(devil.spin) * radius) + (WIND.y * lean);
      dustFX.emit(
        px, ground + height, pz,
        -Math.sin(devil.spin) * (7 + radius), 5 + (Math.random() * 4), Math.cos(devil.spin) * (7 + radius),
        { size: 1.6 + (radius * 0.5), grow: 5 + radius, life: 1.1 + (Math.random() * 0.7), alpha: 0.22 * strength, drag: 1.4 }
      );
    }
  }

  footprints.update(delta, tempSunDir, lightLevel);
  blowingSand.update(delta, {
    centerX: camera.position.x,
    centerZ: camera.position.z,
    windX: WIND.x,
    windZ: WIND.y,
    gust: windGust,
    sunDir: tempSunDir,
    sunColor: sun.color,
    lightLevel,
    sampleGroundHeight,
    getSurfaceType,
  });
  dustFX.update(delta);
}
