// Other players: their models, darts, beams and thumpers.
import * as THREE from "three";
import { getWorldCollisionHitNormal, raptorFootPosition, raycastWorldCollision } from "../world/collision.js";
import { remoteRollPhase } from "../player/roll.js";
import { concealed, fitCloak } from "../player/sand-cloak.js";
import { CONFIG } from "../config.js";
import { updateRemoteGlider } from "../player/glider-model.js";
import { endDeath } from "../player/death.js";
import { updatePlayerCount } from "../hud.js";
import { createPlayer, flight, player, sandMaterial, scene, sfx, worldCollisionMesh } from "../main.js";
import { isWormRider, riderMount } from "../worms/worm-fleet.js";
import { createMaulaProjectileMesh, maulaTrailGeo, maulaTrailMat, triggerMaulaDustPuff } from "../weapons/maula.js";
import { getPlayerAccentColor, sanitizePlayerName } from "./identity.js";
import { animateStride, applyClimbPose, applyHolster, setPlayerTeamColor, updateCrouch } from "../player/player-model.js";
import { tempSupportNormal, tempUp, tempWormTarget } from "../scratch.js";
import { disposeObject3D, setSpiceCargoVisual } from "../missions/spice.js";
import { pendingRemoteCarry, remoteDarts, remotePlayers, state } from "../state.js";
import { sampleGroundHeight } from "../world/arrakis/terrain.js";
import { noteRemoteShot, updateRemoteArms } from "../weapons/weapon-pose.js";

const remoteFxParts = {
  beamCoreGeo: new THREE.CylinderGeometry(0.05, 0.05, 1, 8),
  beamGlowGeo: new THREE.CylinderGeometry(0.11, 0.11, 1, 8),
  beamCoreMat: new THREE.MeshBasicMaterial({ color: 0x9cf2ff, transparent: true, opacity: 0.85, depthWrite: false }),
  beamGlowMat: new THREE.MeshBasicMaterial({ color: 0x5ed3ff, transparent: true, opacity: 0.24, depthWrite: false }),
  postGeo: new THREE.CylinderGeometry(0.22, 0.32, 3.2, 8),
  postMat: new THREE.MeshStandardMaterial({ color: 0x6b5a44, roughness: 0.8, metalness: 0.3, flatShading: true }),
  ringGeo: new THREE.RingGeometry(0.86, 1, 40),
  ringMat: new THREE.MeshBasicMaterial({ color: 0xffcf70, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
};
const tempRemoteFxA = new THREE.Vector3();
const tempRemoteFxB = new THREE.Vector3();

function createNameplateSprite(labelText, colorHex) {
  const text = sanitizePlayerName(labelText) || "Pilgrim";
  const canvas = document.createElement("canvas");
  canvas.width = 448;
  canvas.height = 104;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const bgRgb = `rgba(12, 10, 8, 0.52)`;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = bgRgb;
  const x = 8; const y = 8; const w = canvas.width - 16; const h = canvas.height - 16; const r = 16;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fill();

  ctx.font = "700 44px Arial";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#f7e8c5";
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  texture.minFilter = THREE.LinearFilter;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.renderOrder = 35;
  sprite.position.set(0, 5.4, 0);
  sprite.scale.set(2.55, 0.56, 1);
  return sprite;
}

function createRemotePlayerMesh(team, playerId = "", playerName = "") {
  // Reuse the full player model — already has weapon + cargo userData refs
  const root = createPlayer();
  root.position.set(0, 0, 0);

  // Team indicator ring floating above head
  const indicatorColor = getPlayerAccentColor(team, playerId);
  setPlayerTeamColor(root, indicatorColor);
  const indicatorMat = new THREE.MeshBasicMaterial({ color: indicatorColor });
  const indicator = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.055, 6, 16), indicatorMat);
  indicator.rotation.x = Math.PI / 2;
  indicator.position.y = 3.8;
  root.add(indicator);
  root.userData.teamIndicator = indicator;
  const nameplate = createNameplateSprite(playerName, indicatorColor);
  if (nameplate) {
    root.add(nameplate);
    root.userData.nameplate = nameplate;
  }

  return root;
}

function updateRemotePlayerState(rp) {
  const { mesh, data } = rp;
  const ud = mesh.userData;
  // Weapon visibility
  if (ud.knifeRoot)  ud.knifeRoot.visible  = data.equipped === "knife";
  if (ud.maulaRoot)  ud.maulaRoot.visible   = data.equipped === "maula";
  if (ud.rifleRoot) ud.rifleRoot.visible = data.equipped === "rifle";
  if (ud.launcherRoot) ud.launcherRoot.visible = data.equipped === "launcher";
  if (ud.lasgunRoot) ud.lasgunRoot.visible  = data.equipped === "lasgun";
  // Spice cargo
  const carryingSpice = (Number(data.spiceCarry) || 0) > 0;
  setSpiceCargoVisual(mesh, carryingSpice);
  if (carryingSpice) {
    const pulseOffset = rp.cargoPulseOffset ??= Math.random() * Math.PI * 2;
    const pulse = 0.5 + 0.5 * Math.sin((state.elapsed * 3.8) + pulseOffset);
    if (ud.spiceCargoMat) ud.spiceCargoMat.emissiveIntensity = 0.7 + pulse * 0.8;
    if (ud.spiceGlowMat) ud.spiceGlowMat.opacity = 0.07 + pulse * 0.13;
  }
}

export function addRemotePlayer(data) {
  if (remotePlayers.has(data.id)) return;
  const carry = pendingRemoteCarry.get(data.id);
  if (Number.isFinite(Number(carry))) {
    data.spiceCarry = carry;
    pendingRemoteCarry.delete(data.id);
  }
  const mesh = createRemotePlayerMesh(data.team, data.id, data.name || "");
  mesh.userData.cloakUntil = data.cloakMs ? performance.now() + data.cloakMs : 0;
  mesh.position.set(data.x, data.y, data.z);
  mesh.rotation.y = data.rotY ?? 0;
  scene.add(mesh);
  remotePlayers.set(data.id, { mesh, data: { ...data }, hitFlash: 0, poisonTimer: 0 });
  updateRemotePlayerState(remotePlayers.get(data.id));
  updatePlayerCount();
}

export function removeRemotePlayer(id) {
  const rp = remotePlayers.get(id);
  if (!rp) return;
  endDeath(rp.mesh);
  scene.remove(rp.mesh);
  disposeObject3D(rp.mesh);
  if (rp.beamFx) scene.remove(rp.beamFx);
  if (rp.thumperFx) scene.remove(rp.thumperFx);
  remotePlayers.delete(id);
  pendingRemoteCarry.delete(id);
  updatePlayerCount();
}

// ── Other players' darts, lasgun beams and thumpers (visual only; the server resolves hits) ──
function nearbyShot(sound, origin, range) {
  const distance = origin.distanceTo(player.position);
  if (distance < range) sound.play({ volumeMultiplier: .78 * (1 - distance / range) });
}

export function spawnRemoteDart({ id, darts, x, y, z, direction }) {
  if (![x, y, z, direction?.x, direction?.y, direction?.z].every(Number.isFinite)) return;
  const dir = tempRemoteFxA.set(direction.x, direction.y, direction.z).normalize();
  const mesh = createMaulaProjectileMesh();
  const shooter = remotePlayers.get(id);
  if (shooter) {
    noteRemoteShot(shooter, "maula", dir, mesh.position, darts);
  } else mesh.position.set(x, y + 3.3, z).addScaledVector(dir, 1.1);
  nearbyShot(sfx.maulaFire, mesh.position, 75);
  const velocity = dir.clone().multiplyScalar(CONFIG.maulaProjectileSpeed);
  mesh.quaternion.setFromUnitVectors(tempUp, dir);
  const trailMesh = new THREE.Mesh(maulaTrailGeo, maulaTrailMat);
  scene.add(mesh);
  scene.add(trailMesh);
  remoteDarts.push({ mesh, trailMesh, velocity, age: 0, travelDist: 0 });
}

function createRemoteBeamFx() {
  const group = new THREE.Group();
  group.renderOrder = 8;
  for (const [geo, mat] of [[remoteFxParts.beamCoreGeo, remoteFxParts.beamCoreMat], [remoteFxParts.beamGlowGeo, remoteFxParts.beamGlowMat]]) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = 0.5;
    group.add(mesh);
  }
  scene.add(group);
  return group;
}

function createRemoteThumperFx() {
  const group = new THREE.Group();
  const post = new THREE.Mesh(remoteFxParts.postGeo, remoteFxParts.postMat);
  post.position.y = 1.6;
  post.castShadow = CONFIG.shadowEnabled;
  group.add(post);
  // Each thumper animates its own ring opacity, so the ring gets its own material clone.
  const ring = new THREE.Mesh(remoteFxParts.ringGeo, remoteFxParts.ringMat.clone());
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.1;
  group.add(ring);
  group.userData.ring = ring;
  scene.add(group);
  return group;
}

export function updateRemoteCombatFx(delta) {
  for (let i = remoteDarts.length - 1; i >= 0; i -= 1) {
    const dart = remoteDarts[i];
    const start = tempRemoteFxA.copy(dart.mesh.position);
    dart.velocity.y -= CONFIG.maulaProjectileGravity * delta;
    dart.mesh.position.addScaledVector(dart.velocity, delta);
    dart.age += delta;
    const step = tempRemoteFxB.subVectors(dart.mesh.position, start);
    const stepLen = step.length();
    let rockHit = null;
    if (stepLen > 0.0001 && worldCollisionMesh?.geometry?.boundsTree) {
      rockHit = raycastWorldCollision(start, step.divideScalar(stepLen), stepLen, 0);
      if (rockHit) dart.mesh.position.copy(rockHit.point);
    }
    const velDir = tempRemoteFxB.copy(dart.velocity).normalize();
    dart.mesh.quaternion.setFromUnitVectors(tempUp, velDir);
    dart.travelDist += dart.velocity.length() * delta;
    const trailLen = Math.min(3.5, dart.travelDist);
    dart.trailMesh.position.copy(dart.mesh.position).addScaledVector(velDir, -trailLen * 0.5);
    dart.trailMesh.quaternion.setFromUnitVectors(tempUp, velDir);
    dart.trailMesh.scale.y = trailLen;
    const belowGround = dart.mesh.position.y < sampleGroundHeight(dart.mesh.position.x, dart.mesh.position.z);
    if (rockHit) triggerMaulaDustPuff(rockHit.point, getWorldCollisionHitNormal(rockHit, tempSupportNormal));
    if (rockHit || belowGround || dart.age >= CONFIG.maulaProjectileLifetime) {
      scene.remove(dart.mesh);
      scene.remove(dart.trailMesh);
      remoteDarts.splice(i, 1);
    }
  }

  for (const [, rp] of remotePlayers) {
    const end = rp.data.beamEnd;
    const firing = !rp.dead && rp.data.equipped === "lasgun" && !rp.data.holstered && end && [end.x, end.y, end.z].every(Number.isFinite);
    if (firing) {
      const start = rp.mesh.userData.lasgunMuzzle.getWorldPosition(tempRemoteFxA);
      if (!rp.beamFx?.visible) nearbyShot(sfx.lasgunFire, start, 110);
      rp.beamFx ??= createRemoteBeamFx();
      const dir = tempRemoteFxB.set(end.x, end.y, end.z).sub(start);
      const length = Math.max(0.001, dir.length());
      rp.beamFx.position.copy(start);
      rp.beamFx.quaternion.setFromUnitVectors(tempUp, dir.divideScalar(length));
      rp.beamFx.scale.set(1, length, 1);
    }
    if (rp.beamFx) rp.beamFx.visible = Boolean(firing);

    const th = rp.data.thumper;
    const thumping = th && Number.isFinite(th.x) && Number.isFinite(th.z);
    if (thumping) {
      if (!rp.thumperFx) {
        rp.thumperFx = createRemoteThumperFx();
        rp.thumperPulse = 0;
      }
      rp.thumperFx.position.set(th.x, sampleGroundHeight(th.x, th.z), th.z);
      rp.thumperPulse = (rp.thumperPulse + delta) % CONFIG.thumperPulseInterval;
      const t = rp.thumperPulse / CONFIG.thumperPulseInterval;
      const ring = rp.thumperFx.userData.ring;
      ring.scale.setScalar(1 + t * 9);
      ring.material.opacity = 0.55 * (1 - t);
    }
    if (rp.thumperFx) rp.thumperFx.visible = Boolean(thumping);
  }
}

export function updateRemotePlayers(delta) {
  for (const [, rp] of remotePlayers) {
    if (rp.dead) {
      continue; // death.js moves the body
    }
    rp.mesh.rotation.x = 0;
    rp.mesh.userData.swimming = !!rp.data.swimming;
    rp.mesh.userData.sailing = !!rp.data.boatId;
    const riding = isWormRider(rp.data.id);
    const onFoot = !rp.data.vehicle && !riding && !rp.data.boatId && !rp.data.swimming;
    const rolling = onFoot && !rp.data.climbing && !rp.data.gliding && !rp.data.cloakMs
      ? remoteRollPhase(rp.mesh.userData.rollPhase, rp.data.rollPhase, delta) : 0;
    rp.mesh.userData.rollPhase = rolling;
    updateCrouch(rp.mesh, Boolean(rolling || (onFoot && rp.data.crouching)), delta);
    fitCloak(rp.mesh, sampleGroundHeight);
    const showMarker = !rp.mesh.userData.crouching || !concealed(rp.mesh.userData, player.position.distanceTo(rp.mesh.position));
    rp.mesh.userData.teamIndicator.visible = showMarker;
    if (rp.mesh.userData.nameplate) rp.mesh.userData.nameplate.visible = showMarker;
    const crouch = rp.mesh.userData.crouchAmount;
    if (rp.mesh.userData.nameplate) rp.mesh.userData.nameplate.position.y = 5.4 - crouch * 1.35;
    rp.mesh.userData.teamIndicator.position.y = 3.8 - crouch * 1.3;
    // Remote shield visual
    const rpShield = rp.mesh.userData.shieldVisual;
    if (rpShield) {
      const shieldOn = Boolean(rp.data.shieldActive);
      rp._shieldAlpha = THREE.MathUtils.damp(rp._shieldAlpha || 0, shieldOn ? 1 : 0, 8, delta);
      rpShield.group.visible = rp._shieldAlpha > 0.01;
      if (rpShield.group.visible) {
        const a = rp._shieldAlpha;
        const pulse = 0.5 + 0.5 * Math.sin((state.elapsed * 4.8) + ((rp._shieldPulseOffset ??= Math.random() * Math.PI * 2)));
        rpShield.group.position.y = THREE.MathUtils.lerp(2.78, 1.9, crouch);
        rpShield.group.scale.setScalar(1 + a * 0.035 + pulse * 0.02);
        rp._shieldBlockFlash = Math.max(0, (rp._shieldBlockFlash || 0) - delta * 4.2);
        const blockFlash = rp._shieldBlockFlash || 0;
        rpShield.core.material.opacity = a * (0.2 + pulse * 0.08);
        rpShield.halo.material.opacity = a * (0.16 + pulse * 0.04);
        rpShield.lattice.material.opacity = a * (0.16 + pulse * 0.05);
        rpShield.ringA.material.opacity = a * (0.24 + pulse * 0.06) + blockFlash * 0.35;
        rpShield.ringB.material.opacity = a * (0.2 + pulse * 0.06) + blockFlash * 0.28;
        rpShield.ringA.rotation.z += delta * (0.9 + a * 0.9);
        rpShield.ringB.rotation.y -= delta * (0.75 + a * 0.8);
        rpShield.flashShell.material.opacity = a * (0.06 + pulse * 0.03) + blockFlash * 0.42;
      }
    }
    const { x: walkedX, y: walkedY, z: walkedZ } = rp.mesh.position;
    // Smooth interpolation toward last known position
    tempWormTarget.set(rp.data.x, rp.data.y, rp.data.z);
    // A worm rider stands on the body this page draws, at the seat the server gave them.
    let targetRotY = rp.data.rotY ?? 0;
    const mount = riderMount(rp.data.id);
    if (mount) {
      mount.body.riderPoint(tempWormTarget, mount.rideSeat);
      const direction = mount.body.riderDirection(tempRemoteFxA, mount.rideSeat);
      targetRotY = Math.atan2(direction.x, direction.z);
    }
    const onHull = rp.data.raptorSupport && !riding &&
      raptorFootPosition(flight.crafts, rp.data.raptorSupport, rp.mesh.position);
    if (!onHull) rp.mesh.position.lerp(tempWormTarget, 1 - Math.exp(-18 * delta));
    const diff = ((targetRotY - rp.mesh.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    if (!rolling) rp.mesh.rotation.y += diff * (1 - Math.exp(-14 * delta));
    else if (rp.data.rollPhase) rp.mesh.rotation.y = targetRotY;
    // Walk cycle from how far the figure really moved. A worm rider's legs are posed in worm-ride.js.
    const moved = Math.hypot(rp.mesh.position.x - walkedX, rp.mesh.position.z - walkedZ) / Math.max(delta, 0.001);
    const vertical = Math.abs(rp.mesh.position.y - walkedY) / Math.max(delta, 0.001);
    const falling = !onHull && vertical > 14;
    rp.walkSpeed = THREE.MathUtils.damp(rp.walkSpeed ?? 0, Math.min(moved, 30), 12, delta);
    if (!riding) {
      const wind = sandMaterial.userData.uniforms;
      const dt = Math.max(delta, 0.001);
      animateStride(rp.mesh, rp.walkSpeed, !falling, delta, {
        windX: wind.uWind.value.x, windZ: wind.uWind.value.y, gust: wind.uGust.value,
        vx: (rp.mesh.position.x - walkedX) / dt,
        vy: (rp.mesh.position.y - walkedY) / dt,
        vz: (rp.mesh.position.z - walkedZ) / dt,
      });
    }
    applyClimbPose(rp.mesh, Boolean(rp.data.climbing), Math.min(1, (moved + vertical) / 6), delta);
    updateRemotePlayerState(rp);
    applyHolster(rp.mesh, Boolean(rp.data.holstered), rp.data.equipped, ThopterKit.launcher(rp.data.team).kind); // last: it hides the weapon in the hand
    updateRemoteArms(rp, delta);
    updateRemoteGlider(rp, delta);
    // Poison visual (damage is server-authoritative)
    if (rp.poisonTimer > 0) {
      rp.poisonTimer = Math.max(0, rp.poisonTimer - delta);
    }
    const poisonMat = rp.mesh.userData.poisonMat;
    if (poisonMat && poisonMat.emissive) {
      const poisonStrength = THREE.MathUtils.clamp(rp.poisonTimer / CONFIG.maulaPoisonDuration, 0, 1);
      const poisonPulse = poisonStrength > 0 ? 0.5 + Math.sin(state.elapsed * 6) * 0.5 : 0;
      rp.hitFlash = Math.max(0, rp.hitFlash - delta * 3.5);
      poisonMat.emissive.setRGB(
        0.55 - poisonStrength * 0.45,
        0.20 + poisonStrength * 0.55,
        0.14 - poisonStrength * 0.10
      );
      poisonMat.emissiveIntensity = (Math.min(rp.hitFlash, 1.6) * 0.5) + (poisonPulse * 0.22);
    }
  }
}
