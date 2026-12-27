// Lasgun: aiming, beam, rock burns and damage.
import * as THREE from "three";
import { getWorldCollisionHitNormal, raycastWorldCollision } from "./collision.js";
import { CONFIG, randomRange } from "./config.js";
import { segmentHitsSphere } from "./knife.js";
import {
  audioState, camera, controls, flight, lasgunBeam, lasgunRockFX, player, scene, sfx,
  shieldedDummies, thumper,
} from "./main.js";
import { getAllTrainingDummies } from "./maula.js";
import { sendMoveUpdate } from "./multiplayer.js";
import { emitNoiseImpulse } from "./noise.js";
import { npcs } from "./npcs.js";
import {
  tempForward, tempKnifeDir, tempKnifeOffset, tempLasgunAimPoint, tempMaulaOrigin,
  tempProjectileCenter, tempProjectileDelta, tempSupportNormal, tempUp,
} from "./scratch.js";
import { resetHoltzmanFuse, triggerHoltzmanDetonation } from "./shield.js";
import { cancelHarvest } from "./spice.js";
import { mp, remotePlayers, state } from "./state.js";
import { hitTarget, triggerRemoteShieldBlockFeedback } from "./targets.js";
import { sampleGroundHeight } from "./terrain.js";
import { setThumperActive } from "./thumper.js";
import { broadcastWormRadio } from "./worm.js";

const tempLasgunImpact = new THREE.Vector3();
const tempLasgunEnd = new THREE.Vector3();

export function getLasgunAimPoint(out) {
  camera.getWorldDirection(tempKnifeDir);
  const dir = tempKnifeDir;
  const camPos = camera.position;

  // Rock/geometry hit
  const rockHit = raycastWorldCollision(camPos, dir, CONFIG.lasgunRange, 0.3);
  let aimDist = rockHit ? rockHit.distance : CONFIG.lasgunRange;

  // March along ray to find terrain intersection (cap at 300 — beyond fog)
  const marchMax = Math.min(aimDist, 300);
  const stepSize = 5;
  const steps = Math.ceil(marchMax / stepSize);
  for (let i = 1; i <= steps; i += 1) {
    const d = Math.min(i * stepSize, marchMax);
    const rx = camPos.x + dir.x * d;
    const rz = camPos.z + dir.z * d;
    if (camPos.y + dir.y * d <= sampleGroundHeight(rx, rz)) {
      aimDist = d;
      break;
    }
  }

  out.copy(camPos).addScaledVector(dir, aimDist);
  return out;
}

function getLasgunOrigin(out = tempMaulaOrigin) {
  const muzzle = player.userData.lasgunMuzzle;
  if (muzzle) {
    muzzle.getWorldPosition(out);
  } else {
    out.copy(player.position);
    out.y += 3.4;
  }
  return out;
}

export function tryLasgunAttack() {
  if (
    state.paused ||
    !controls.isLocked ||
    state.wormPhase === "devour" ||
    state.wormPhase === "recover" ||
    state.holtzmanDeathTimer > 0
  ) {
    return false;
  }
  if (state.lasgunCharge <= 0.01) {
    broadcastWormRadio("Lasgun power depleted.");
    return false;
  }
  if (state.lasgunFiring) return false;
  cancelHarvest();
  state.lasgunFiring = true;
  state.lasgunSpinUpTimer = CONFIG.lasgunSpinUpDuration;
  state.lasgunFovPunchTimer = CONFIG.lasgunFovPunchDuration;
  sfx.lasgunFire.play({ volumeMultiplier: 0.92 });
  sfx.lasgunHum.start();
  return true;
}

export function createLasgunRockFX() {
  const Z_AXIS = new THREE.Vector3(0, 0, 1);
  const tempQ = new THREE.Quaternion();
  const tempVelDir = new THREE.Vector3();

  // Outer scorch (dark soot, slow fade) + inner hot ring (orange, fast
  // fade, additive). Two meshes per slot so the burn reads as a *burn*
  // and not a flat decal.
  const scorchGeo = new THREE.CircleGeometry(0.4, 16);
  const scorches = Array.from({ length: 12 }, () => {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x0d0700, transparent: true, opacity: 0,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh(scorchGeo, mat);
    mesh.visible = false;
    scene.add(mesh);

    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xff7722, transparent: true, opacity: 0,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
      blending: THREE.AdditiveBlending,
    });
    const innerMesh = new THREE.Mesh(scorchGeo, innerMat);
    innerMesh.visible = false;
    scene.add(innerMesh);

    return { mesh, mat, innerMesh, innerMat, timer: 0, duration: 5, innerTimer: 0, innerDuration: 0.55 };
  });

  // Sparks — bumped from 3,2 to 6,4 segments so they're not visibly
  // bipyramids. Per-frame they get oriented along velocity and scaled
  // non-uniformly so they read as molten ejecta streaks.
  const sparkGeo = new THREE.SphereGeometry(0.06, 6, 4);
  const sparks = Array.from({ length: 30 }, () => {
    const mat = new THREE.MeshBasicMaterial({ color: 0xff8800 });
    const mesh = new THREE.Mesh(sparkGeo, mat.clone());
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, mat: mesh.material, velocity: new THREE.Vector3(), timer: 0, duration: 0 };
  });

  const flashGeo = new THREE.CircleGeometry(1, 16);
  const flashes = Array.from({ length: 4 }, () => {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffcc44, transparent: true, opacity: 0,
      depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
    });
    const mesh = new THREE.Mesh(flashGeo, mat);
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, mat, timer: 0 };
  });

  return { scorches, sparks, flashes, Z_AXIS, tempQ, tempVelDir, _si: 0, _pi: 0, _fi: 0 };
}

function triggerLasgunRockHit(pos, normal) {
  const fx = lasgunRockFX;
  fx.tempQ.setFromUnitVectors(fx.Z_AXIS, normal);

  // Scorch mark — outer dark soot decal
  const sc = fx.scorches[fx._si % fx.scorches.length];
  fx._si++;
  const scorchScale = randomRange(0.5, 1.1);
  sc.mesh.position.copy(pos).addScaledVector(normal, 0.03);
  sc.mesh.quaternion.copy(fx.tempQ);
  sc.mesh.scale.setScalar(scorchScale);
  sc.mat.opacity = 0.72;
  sc.timer = 5.0;
  sc.duration = 5.0;
  sc.mesh.visible = true;

  // Inner hot ring — bright orange that fades quickly, sells the burn
  sc.innerMesh.position.copy(pos).addScaledVector(normal, 0.035);
  sc.innerMesh.quaternion.copy(fx.tempQ);
  sc.innerMesh.scale.setScalar(scorchScale * 0.46);
  sc.innerMat.opacity = 0.92;
  sc.innerTimer = sc.innerDuration;
  sc.innerMesh.visible = true;

  // Spark burst
  for (let i = 0; i < 6; i += 1) {
    const sp = fx.sparks[fx._pi % fx.sparks.length];
    fx._pi++;
    sp.mesh.position.copy(pos);
    const speed = randomRange(1.8, 5.0);
    sp.velocity.set(
      normal.x + (Math.random() - 0.5) * 0.9,
      normal.y + (Math.random() - 0.5) * 0.9,
      normal.z + (Math.random() - 0.5) * 0.9
    ).normalize().multiplyScalar(speed);
    sp.duration = randomRange(0.22, 0.52);
    sp.timer = sp.duration;
    sp.mat.color.setHex(Math.random() > 0.4 ? 0xffaa00 : 0xff5500);
    sp.mesh.scale.setScalar(1);
    sp.mesh.visible = true;
  }

  // Impact flash
  const fl = fx.flashes[fx._fi % fx.flashes.length];
  fx._fi++;
  fl.mesh.position.copy(pos).addScaledVector(normal, 0.04);
  fl.mesh.quaternion.copy(fx.tempQ);
  fl.mesh.scale.setScalar(0.04);
  fl.mat.opacity = 0.95;
  fl.timer = 0.14;
  fl.mesh.visible = true;
}

export function updateLasgunRockFX(delta) {
  const fx = lasgunRockFX;

  for (const sc of fx.scorches) {
    if (sc.mesh.visible) {
      sc.timer -= delta;
      if (sc.timer <= 0) {
        sc.mesh.visible = false;
      } else {
        sc.mat.opacity = 0.72 * (sc.timer / sc.duration);
      }
    }
    // Inner hot ring — independent fast fade so it disappears while the
    // outer soot decal lingers for the full 5s.
    if (sc.innerMesh.visible) {
      sc.innerTimer -= delta;
      if (sc.innerTimer <= 0) {
        sc.innerMesh.visible = false;
      } else {
        sc.innerMat.opacity = 0.92 * (sc.innerTimer / sc.innerDuration);
      }
    }
  }

  for (const sp of fx.sparks) {
    if (!sp.mesh.visible) continue;
    sp.timer -= delta;
    if (sp.timer <= 0) { sp.mesh.visible = false; continue; }
    sp.velocity.y -= 16 * delta;
    sp.mesh.position.addScaledVector(sp.velocity, delta);
    // Velocity-aligned stretch — the long axis grows with current speed
    // so fast sparks read as motion-blur streaks, slow ones round out.
    const speed = sp.velocity.length();
    const fade = sp.timer / sp.duration;
    const stretch = THREE.MathUtils.clamp(speed * 0.18, 0.5, 2.6);
    sp.mesh.scale.set(0.55 * fade, stretch * fade, 0.55 * fade);
    if (speed > 0.01) {
      fx.tempVelDir.copy(sp.velocity).divideScalar(speed);
      sp.mesh.quaternion.setFromUnitVectors(tempUp, fx.tempVelDir);
    }
  }

  for (const fl of fx.flashes) {
    if (!fl.mesh.visible) continue;
    fl.timer -= delta;
    if (fl.timer <= 0) { fl.mesh.visible = false; continue; }
    const t = 1 - (fl.timer / 0.14);
    fl.mesh.scale.setScalar(0.04 + t * 0.72);
    fl.mat.opacity = 0.95 * (fl.timer / 0.14);
  }
}

export function updateLasgunBeam(delta) {
  // Lasgun charge recharge when not firing
  if (!state.lasgunFiring) {
    state.lasgunCharge = Math.min(1, state.lasgunCharge + delta * CONFIG.lasgunRechargeRate);
  }

  if (!state.lasgunFiring) {
    resetHoltzmanFuse();
    return;
  }

  // Stop conditions
  if (state.paused || !controls.isLocked || state.equippedWeapon !== "lasgun" ||
      state.wormPhase === "devour" || state.wormPhase === "recover" ||
      state.holtzmanDeathTimer > 0) {
    state.lasgunFiring = false;
    resetHoltzmanFuse();
    sfx.lasgunHum.stop();
    return;
  }

  // Drain power — skip once Holtzman resonance has begun (can't abort the reaction)
  if (state.holtzmanFuse === 0) {
    state.lasgunCharge = Math.max(0, state.lasgunCharge - delta * CONFIG.lasgunDrainRate);
    if (state.lasgunCharge <= 0) {
      state.lasgunFiring = false;
      broadcastWormRadio("Lasgun power depleted.");
      sfx.lasgunHum.stop();
      return;
    }
  }

  // Strain effect — pitch hum darker as charge dies
  sfx.lasgunHum.setCharge(state.lasgunCharge);

  // Screen-space aim: cast from camera to world point, fire from muzzle toward it
  const aimPoint = getLasgunAimPoint(tempLasgunAimPoint);
  const origin = getLasgunOrigin(tempMaulaOrigin);
  // Snap aim to NPC hitboxes along camera ray (prevents muzzle parallax misses)
  camera.getWorldDirection(tempForward);
  let lasgunAimDist = aimPoint.distanceTo(camera.position);
  const snapAim = (pivot, radius) => {
    pivot.getWorldPosition(tempProjectileCenter);
    const t = tempKnifeOffset.subVectors(tempProjectileCenter, camera.position).dot(tempForward);
    if (t < 0.5 || t >= lasgunAimDist) return;
    tempKnifeDir.copy(camera.position).addScaledVector(tempForward, t);
    if (tempKnifeDir.distanceTo(tempProjectileCenter) < radius + 0.6) {
      lasgunAimDist = t;
      aimPoint.copy(tempProjectileCenter);
    }
  };
  for (const npc of npcs) {
    if (npc.dead) continue;
    snapAim(npc.headDot, npc.headHitRadius);
    snapAim(npc.targetPivot, npc.bodyHitRadius);
  }
  for (const dummy of getAllTrainingDummies()) {
    if (!dummy || dummy.dead) continue;
    snapAim(dummy.headDot, CONFIG.trainingDummyHeadRadius);
    snapAim(dummy.targetPivot, CONFIG.trainingDummyHitRadius);
  }
  for (const sd of shieldedDummies) {
    if (!sd || sd.dead) continue;
    snapAim(sd.headDot, CONFIG.trainingDummyHeadRadius);
    snapAim(sd.targetPivot, CONFIG.trainingDummyHitRadius);
  }
    for (const [, rp] of remotePlayers) {
      tempProjectileCenter.set(rp.mesh.position.x, rp.mesh.position.y + 2.56, rp.mesh.position.z);
      const tB = tempKnifeOffset.subVectors(tempProjectileCenter, camera.position).dot(tempForward);
      if (tB >= 0.5 && tB < lasgunAimDist) {
        tempKnifeDir.copy(camera.position).addScaledVector(tempForward, tB);
        if (tempKnifeDir.distanceTo(tempProjectileCenter) < 1.4 + 1.2) {
          lasgunAimDist = tB; aimPoint.copy(tempProjectileCenter);
        }
      }
      tempProjectileCenter.set(rp.mesh.position.x, rp.mesh.position.y + 4.66, rp.mesh.position.z);
      const tH = tempKnifeOffset.subVectors(tempProjectileCenter, camera.position).dot(tempForward);
      if (tH >= 0.5 && tH < lasgunAimDist) {
        tempKnifeDir.copy(camera.position).addScaledVector(tempForward, tH);
        if (tempKnifeDir.distanceTo(tempProjectileCenter) < 0.55 + 1.0) {
          lasgunAimDist = tH; aimPoint.copy(tempProjectileCenter);
        }
      }
    }
  const strikeDir = tempKnifeDir.subVectors(aimPoint, origin).normalize();
    player.rotation.y = Math.atan2(tempForward.x, tempForward.z);

  let maxDistance = origin.distanceTo(aimPoint);
    const rockHit = raycastWorldCollision(origin, strikeDir, maxDistance, 0.35);
    if (rockHit && rockHit.distance < maxDistance) {
      maxDistance = rockHit.distance;
    }

  tempLasgunEnd.copy(origin).addScaledVector(strikeDir, maxDistance);
  let bestDistance = maxDistance + 1;
  let bestType = null;
  let bestHeadshot = false;

  if (thumper.active && segmentHitsSphere(origin, tempLasgunEnd, thumper.group.position, CONFIG.knifeThumperHitRadius + 0.18)) {
    const d = origin.distanceTo(thumper.group.position);
    if (d < bestDistance) { bestDistance = d; bestType = "thumper"; bestHeadshot = false; }
  }

  let bestDummy = null;
  for (const dummy of getAllTrainingDummies()) {
    if (!dummy || dummy.dead) continue;
    dummy.headDot.getWorldPosition(tempProjectileCenter);
    if (segmentHitsSphere(origin, tempLasgunEnd, tempProjectileCenter, CONFIG.trainingDummyHeadRadius + 0.08)) {
      const d = origin.distanceTo(tempProjectileCenter);
      if (d < bestDistance) { bestDistance = d; bestType = "dummy"; bestHeadshot = true; bestDummy = dummy; }
    }
    dummy.targetPivot.getWorldPosition(tempProjectileCenter);
    if (segmentHitsSphere(origin, tempLasgunEnd, tempProjectileCenter, CONFIG.trainingDummyHitRadius + 0.1)) {
      const d = origin.distanceTo(tempProjectileCenter);
      if (d < bestDistance && bestType !== "dummy") { bestDistance = d; bestType = "dummy"; bestHeadshot = false; bestDummy = dummy; }
    }
  }

  let bestShieldedDummy = null;
  let bestShieldedNpc = null;
  let bestShieldedRemote = null;
  let bestRemoteId = null;
  let bestCraft = null;
  for (const sd of shieldedDummies) {
    if (!sd || sd.dead) continue;
    sd.headDot.getWorldPosition(tempProjectileCenter);
    if (segmentHitsSphere(origin, tempLasgunEnd, tempProjectileCenter, CONFIG.trainingDummyHeadRadius + 0.08)) {
      const d = origin.distanceTo(tempProjectileCenter);
      if (d < bestDistance) { bestDistance = d; bestType = "shielded"; bestHeadshot = true; bestShieldedDummy = sd; }
    }
    sd.targetPivot.getWorldPosition(tempProjectileCenter);
    if (segmentHitsSphere(origin, tempLasgunEnd, tempProjectileCenter, CONFIG.trainingDummyHitRadius + 0.1)) {
      const d = origin.distanceTo(tempProjectileCenter);
      if (d < bestDistance && bestType !== "shielded") { bestDistance = d; bestType = "shielded"; bestHeadshot = false; bestShieldedDummy = sd; }
    }
  }

  for (let ni = 0; ni < npcs.length; ni++) {
    const npc = npcs[ni];
    if (npc.dead) continue;
    npc.headDot.getWorldPosition(tempProjectileCenter);
    if (segmentHitsSphere(origin, tempLasgunEnd, tempProjectileCenter, npc.headHitRadius + 0.25)) {
      const d = origin.distanceTo(tempProjectileCenter);
      if (d < bestDistance) {
        bestDistance = d;
        bestType = npc.shieldActive ? "shielded_npc" : "npc:" + ni;
        bestHeadshot = true;
        bestShieldedNpc = npc.shieldActive ? npc : null;
      }
    }
    npc.targetPivot.getWorldPosition(tempProjectileCenter);
    if (segmentHitsSphere(origin, tempLasgunEnd, tempProjectileCenter, npc.bodyHitRadius + 0.25)) {
      const d = origin.distanceTo(tempProjectileCenter);
      if (d < bestDistance) {
        bestDistance = d;
        bestType = npc.shieldActive ? "shielded_npc" : "npc:" + ni;
        bestHeadshot = false;
        bestShieldedNpc = npc.shieldActive ? npc : null;
      }
    }
  }

  // Remote players (body y+2.56 r=1.4, head y+4.66 r=0.55)
  for (const [, rp] of remotePlayers) {
    if (rp.data.shieldActive) {
      tempProjectileCenter.set(rp.mesh.position.x, rp.mesh.position.y + 2.56, rp.mesh.position.z);
      if (segmentHitsSphere(origin, tempLasgunEnd, tempProjectileCenter, 1.4 + 0.25)) {
        const d = origin.distanceTo(tempProjectileCenter);
        if (d < bestDistance) { bestDistance = d; bestType = "shielded_remote"; bestHeadshot = false; bestShieldedRemote = rp; }
      }
      tempProjectileCenter.set(rp.mesh.position.x, rp.mesh.position.y + 4.66, rp.mesh.position.z);
      if (segmentHitsSphere(origin, tempLasgunEnd, tempProjectileCenter, 0.55 + 0.25)) {
        const d = origin.distanceTo(tempProjectileCenter);
        if (d < bestDistance) { bestDistance = d; bestType = "shielded_remote"; bestHeadshot = true; bestShieldedRemote = rp; }
      }
      continue;
    }
    tempProjectileCenter.set(rp.mesh.position.x, rp.mesh.position.y + 2.56, rp.mesh.position.z);
    if (segmentHitsSphere(origin, tempLasgunEnd, tempProjectileCenter, 1.4 + 0.9)) {
      const d = origin.distanceTo(tempProjectileCenter);
      if (d < bestDistance) { bestDistance = d; bestType = "remote"; bestHeadshot = false; bestRemoteId = rp.data.id; }
    }
    tempProjectileCenter.set(rp.mesh.position.x, rp.mesh.position.y + 4.66, rp.mesh.position.z);
    if (segmentHitsSphere(origin, tempLasgunEnd, tempProjectileCenter, 0.55 + 0.7)) {
      const d = origin.distanceTo(tempProjectileCenter);
      if (d < bestDistance) { bestDistance = d; bestType = "remote"; bestHeadshot = true; bestRemoteId = rp.data.id; }
    }
  }

  // A Raptor Scout's hull
  const craftHit = flight.hitTest(origin, tempLasgunEnd, 0.3);
  if (craftHit && craftHit.distance < bestDistance) {
    bestDistance = craftHit.distance;
    bestType = "raptor";
    bestCraft = craftHit.craft;
  }

  const impactPoint = bestType
    ? tempLasgunImpact.copy(origin).addScaledVector(strikeDir, bestDistance)
    : tempLasgunEnd;

  if (bestType === "thumper") {
    setThumperActive(false);
    broadcastWormRadio("Lasgun beam sheared through the thumper.");
  } else if (bestType === "dummy" && bestDummy) {
    hitTarget(bestDummy, 0.35, CONFIG.lasgunDPS * delta, { continuous: true });
  } else if (bestType && bestType.startsWith("npc:")) {
    const ni = parseInt(bestType.slice(4));
    hitTarget(npcs[ni], 0.4, CONFIG.lasgunDPS * delta, { continuous: true });
  } else if (bestType === "raptor") {
    flight.strike(bestCraft, "lasgun", CONFIG.lasgunDPS * delta);
  } else if (bestType === "remote" && bestRemoteId) {
      // Server damage is time-based, so ~20 Hz loses nothing and stays under its rate limit.
      const nowMs = performance.now();
      if (nowMs - mp.lastLasgunHitAt >= 50) {
        mp.lastLasgunHitAt = nowMs;
        sendMoveUpdate();
        mp.emit("hitPlayer", { targetId: bestRemoteId, attackType: "lasgun" });
      }
  } else if (bestType === "shielded" && bestShieldedDummy) {
    if (state.holtzmanFuse === 0) sfx.holtzmanFuse.start();
    state.holtzmanFuse += delta;
    // Immediate strobe — any contact starts the warning
    bestShieldedDummy.shieldHitFlash = Math.sin(state.elapsed * 45) > 0 ? 1.0 : 0.05;
    bestShieldedDummy.shieldMessageTimer = (bestShieldedDummy.shieldMessageTimer || 0) - delta;
    if (bestShieldedDummy.shieldMessageTimer <= 0) {
      const fusePercent = Math.round((state.holtzmanFuse / CONFIG.holtzmanWarningTime) * 100);
      broadcastWormRadio(`WARNING — HOLTZMAN RESONANCE ${fusePercent}% — RELEASE BEAM!`);
      bestShieldedDummy.shieldMessageTimer = 0.12;
    }
    if (state.holtzmanFuse >= CONFIG.holtzmanWarningTime) {
      triggerHoltzmanDetonation(bestShieldedDummy.group.position.clone(), { emitNetwork: true });
    }
  } else if (bestType === "shielded_npc" && bestShieldedNpc) {
    if (state.holtzmanFuse === 0) sfx.holtzmanFuse.start();
    state.holtzmanFuse += delta;
    bestShieldedNpc.shieldHitFlash = Math.sin(state.elapsed * 45) > 0 ? 1.0 : 0.05;
    bestShieldedNpc.shieldMessageTimer = (bestShieldedNpc.shieldMessageTimer || 0) - delta;
    if (bestShieldedNpc.shieldMessageTimer <= 0) {
      const fusePercent = Math.round((state.holtzmanFuse / CONFIG.holtzmanWarningTime) * 100);
      broadcastWormRadio(`WARNING — HOLTZMAN RESONANCE ${fusePercent}% — RELEASE BEAM!`);
      bestShieldedNpc.shieldMessageTimer = 0.12;
    }
    if (state.holtzmanFuse >= CONFIG.holtzmanWarningTime) {
      triggerHoltzmanDetonation(bestShieldedNpc.group.position.clone(), { emitNetwork: true });
    }
  } else if (bestType === "shielded_remote" && bestShieldedRemote) {
    if (state.holtzmanFuse === 0) sfx.holtzmanFuse.start();
    state.holtzmanFuse += delta;
    triggerRemoteShieldBlockFeedback(bestShieldedRemote, bestShieldedRemote.mesh.position);
    if (state.holtzmanFuse >= CONFIG.holtzmanWarningTime) {
      triggerHoltzmanDetonation(bestShieldedRemote.mesh.position.clone(), { emitNetwork: true, targetId: bestShieldedRemote.data.id });
    }
  }
  if (bestType !== "shielded" && bestType !== "shielded_npc" && bestType !== "shielded_remote") {
    resetHoltzmanFuse();
  }

  // Rock impact FX
  if (bestType === null && rockHit) {
    state.lasgunRockHitTimer = Math.max(0, state.lasgunRockHitTimer - delta);
    if (state.lasgunRockHitTimer <= 0) {
      const hitNormal = getWorldCollisionHitNormal(rockHit, tempSupportNormal);
      triggerLasgunRockHit(tempLasgunEnd, hitNormal);
      state.lasgunRockHitTimer = 0.15;
    }
  } else {
    state.lasgunRockHitTimer = 0;
  }

  state.lasgunBeamStart.copy(origin);
  state.lasgunBeamEnd.copy(impactPoint);
  state.lasgunBeamTimer = CONFIG.lasgunBeamDuration + delta;

  // Noise at intervals
  state.lasgunNoiseTimer = Math.max(0, state.lasgunNoiseTimer - delta);
  if (state.lasgunNoiseTimer <= 0) {
    emitNoiseImpulse(CONFIG.lasgunFireNoiseImpulse * 0.5);
    state.lasgunNoiseTimer = 0.28;
  }

  state.lasgunFireTimer = CONFIG.lasgunFireDuration * 0.5;
}

export function updateLasgunCombat(delta) {
  if (state.lasgunFireTimer > 0) {
    state.lasgunFireTimer = Math.max(0, state.lasgunFireTimer - delta);
  }
  if (state.lasgunBeamTimer > 0) {
    state.lasgunBeamTimer = Math.max(0, state.lasgunBeamTimer - delta);
  }
  if (state.lasgunSpinUpTimer > 0) {
    state.lasgunSpinUpTimer = Math.max(0, state.lasgunSpinUpTimer - delta);
  }
  if (state.lasgunFovPunchTimer > 0) {
    state.lasgunFovPunchTimer = Math.max(0, state.lasgunFovPunchTimer - delta);
  }
  // Spin-up swell — sin half-wave on (1 - timer/duration), peaks mid-curve
  const spinUpProgress = state.lasgunSpinUpTimer > 0
    ? 1 - (state.lasgunSpinUpTimer / CONFIG.lasgunSpinUpDuration)
    : 0;
  const spinUpSwell = state.lasgunSpinUpTimer > 0
    ? Math.sin(spinUpProgress * Math.PI)
    : 0;

  const beamVisible = state.lasgunBeamTimer > 0;
  lasgunBeam.group.visible = beamVisible;
  if (beamVisible) {
    tempProjectileDelta.subVectors(state.lasgunBeamEnd, state.lasgunBeamStart);
    const length = Math.max(0.001, tempProjectileDelta.length());
    lasgunBeam.group.position.copy(state.lasgunBeamStart);
    lasgunBeam.group.quaternion.setFromUnitVectors(tempUp, tempProjectileDelta.normalize());
    // Charge-state tint — strain ramps 0→1 as charge drops from 50%→0%
    const strain = THREE.MathUtils.clamp(1 - state.lasgunCharge / 0.5, 0, 1);
    const strained = lasgunBeam.strainedColor;
    lasgunBeam.core.material.color.copy(lasgunBeam.baseCoreColor).lerp(strained, strain);
    lasgunBeam.glow.material.color.copy(lasgunBeam.baseGlowColor).lerp(strained, strain);
    lasgunBeam.flash.material.color.copy(lasgunBeam.baseFlashColor).lerp(strained, strain);
    lasgunBeam.impactFlash.material.color.copy(lasgunBeam.baseImpactFlashColor).lerp(strained, strain);
    lasgunBeam.muzzleLight.color.copy(lasgunBeam.baseMuzzleLightColor).lerp(strained, strain);
    lasgunBeam.impactLight.color.copy(lasgunBeam.baseImpactLightColor).lerp(strained, strain);
    // Per-frame animation — desync core and glow throb so the beam wobbles organically
    const throbCore = 1 + Math.sin(state.elapsed * 30) * 0.08;
    const throbGlow = 1 + Math.sin(state.elapsed * 22 + 0.7) * 0.16;
    lasgunBeam.core.position.set(0, length * 0.5, 0);
    lasgunBeam.glow.position.set(0, length * 0.5, 0);
    lasgunBeam.core.scale.set(throbCore, length, throbCore);
    lasgunBeam.glow.scale.set(throbGlow, length, throbGlow);
    lasgunBeam.flash.position.set(0, 0, 0);
    // Spin-up swell — punches the muzzle flash size and brightness mid-curve
    lasgunBeam.flash.scale.setScalar(1 + spinUpSwell * 1.8);
    const alpha = state.lasgunFiring ? 1.0 : (state.lasgunBeamTimer / CONFIG.lasgunBeamDuration);
    lasgunBeam.core.material.opacity = 0.2 + (alpha * 0.72);
    lasgunBeam.glow.material.opacity = 0.08 + (alpha * 0.24);
    lasgunBeam.flash.material.opacity = 0.18 + (alpha * 0.5) + (spinUpSwell * 0.4);
    // Impact-end glow — sits where the beam meets the rock, scale-pulses
    const impactPulse = 1 + Math.sin(state.elapsed * 18) * 0.18;
    lasgunBeam.impactFlash.position.set(0, length, 0);
    lasgunBeam.impactFlash.scale.setScalar(impactPulse);
    lasgunBeam.impactFlash.material.opacity = alpha * 0.95;
    // Dynamic lights — muzzle pegged at start, impact pegged at far end,
    // both with high-frequency intensity flicker for live-energy feel.
    // Spin-up boosts the muzzle light briefly so the ignition lights up
    // the gun and the player's right side in time with the audio swell.
    const flicker = Math.sin(state.elapsed * 47) * 0.12;
    lasgunBeam.muzzleLight.intensity = alpha * (8 + flicker * 6) + spinUpSwell * 14;
    lasgunBeam.impactLight.position.set(0, length, 0);
    lasgunBeam.impactLight.intensity = alpha * (12 + flicker * 8);
  }

  const armPivot = player.userData.rightArmPivot;
  const lasgunRoot = player.userData.lasgunRoot;
  if (!armPivot || !lasgunRoot) return;
  lasgunRoot.visible = state.equippedWeapon === "lasgun";
  if (state.equippedWeapon !== "lasgun") return;

  let recoil = 0;
  if (state.lasgunFiring) {
    recoil = 0.22;
  } else if (state.lasgunFireTimer > 0) {
    const fireProgress = 1 - (state.lasgunFireTimer / CONFIG.lasgunFireDuration);
    recoil = Math.sin(fireProgress * Math.PI);
  }

  armPivot.rotation.x = THREE.MathUtils.lerp(0.12, -0.18, recoil);
  armPivot.rotation.y = THREE.MathUtils.lerp(-0.02, -0.12, recoil);
  armPivot.rotation.z = THREE.MathUtils.lerp(0.24, 0.08, recoil);

  lasgunRoot.rotation.x = THREE.MathUtils.lerp(1.38, 1.18, recoil);
  lasgunRoot.rotation.y = THREE.MathUtils.lerp(-0.04, -0.10, recoil);
  lasgunRoot.rotation.z = THREE.MathUtils.lerp(0.14, 0.02, recoil);
}

// Procedural lightsaber-style hum for the lasgun beam — Web Audio synth.
// Two detuned saws + bandpass-filtered noise + LFO vibrato + lowpass.
// Built lazily on first start() so the AudioContext is created after a
// user gesture (browser autoplay policy).
export function createLasgunHum() {
  let ctx = null;
  let nodes = null;

  function build() {
    if (nodes) return nodes;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();

    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 820;
    lowpass.Q.value = 0.7;
    lowpass.connect(master);

    const oscGain = ctx.createGain();
    oscGain.gain.value = 0.22;
    oscGain.connect(lowpass);

    const osc1 = ctx.createOscillator();
    osc1.type = "sawtooth";
    osc1.frequency.value = 95;
    osc1.connect(oscGain);

    const osc2 = ctx.createOscillator();
    osc2.type = "sawtooth";
    osc2.frequency.value = 142;
    osc2.detune.value = 7;
    osc2.connect(oscGain);

    // LFO vibrato — wobble both oscillators ±10 cents at ~5 Hz
    const lfo = ctx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.value = 5.2;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 10;
    lfo.connect(lfoGain);
    lfoGain.connect(osc1.detune);
    lfoGain.connect(osc2.detune);

    // Bandpass-filtered noise — high-frequency edge crackle
    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const noiseData = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseData.length; i += 1) noiseData[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    noise.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = "bandpass";
    noiseFilter.frequency.value = 2400;
    noiseFilter.Q.value = 6;

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.06;

    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(master);

    osc1.start();
    osc2.start();
    lfo.start();
    noise.start();

    nodes = { master, lowpass, oscGain, osc1, osc2, noiseGain };
    return nodes;
  }

  return {
    start() {
      if (!audioState.enabled) return;
      const n = build();
      if (!n) return;
      if (ctx.state === "suspended") ctx.resume();
      const now = ctx.currentTime;
      const peak = 0.34 * CONFIG.sfxMasterVolume;
      n.master.gain.cancelScheduledValues(now);
      n.master.gain.setValueAtTime(n.master.gain.value, now);
      n.master.gain.linearRampToValueAtTime(peak, now + 0.05);
      // Ignition pitch swell — start ~50% above target and slide down
      n.osc1.frequency.cancelScheduledValues(now);
      n.osc1.frequency.setValueAtTime(150, now);
      n.osc1.frequency.exponentialRampToValueAtTime(95, now + 0.13);
      n.osc2.frequency.cancelScheduledValues(now);
      n.osc2.frequency.setValueAtTime(220, now);
      n.osc2.frequency.exponentialRampToValueAtTime(142, now + 0.13);
    },
    stop() {
      if (!nodes) return;
      const now = ctx.currentTime;
      nodes.master.gain.cancelScheduledValues(now);
      nodes.master.gain.setValueAtTime(nodes.master.gain.value, now);
      nodes.master.gain.linearRampToValueAtTime(0, now + 0.09);
    },
    // Strain effect — darken the filter and tighten oscGain as charge dies
    setCharge(pct) {
      if (!nodes) return;
      const strain = Math.max(0, Math.min(1, 1 - pct / 0.3));
      nodes.lowpass.frequency.value = 820 - strain * 440;
      nodes.oscGain.gain.value = 0.22 - strain * 0.06;
    },
  };
}

export function createLasgunBeam() {
  const group = new THREE.Group();
  group.visible = false;
  group.renderOrder = 8;

  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 1, 8),
    new THREE.MeshBasicMaterial({
      color: 0x9cf2ff,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    })
  );
  group.add(core);

  const glow = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.11, 1, 8),
    new THREE.MeshBasicMaterial({
      color: 0x5ed3ff,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    })
  );
  group.add(glow);

  const flash = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 8, 8),
    new THREE.MeshBasicMaterial({
      color: 0xc9fbff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    })
  );
  group.add(flash);

  // Impact-end glow — repositioned each frame to (0, length, 0). Brighter
  // and slightly larger than the muzzle flash so the impact reads as the
  // hot spot of the beam.
  const impactFlash = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 10, 10),
    new THREE.MeshBasicMaterial({
      color: 0xddfaff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  group.add(impactFlash);

  // Dynamic lights — cyan glow at the muzzle and at the impact point.
  // Intensity is driven each frame by updateLasgunCombat from the beam alpha.
  const muzzleLight = new THREE.PointLight(0x9cf2ff, 0, 14, 2);
  muzzleLight.position.set(0, 0, 0);
  group.add(muzzleLight);

  const impactLight = new THREE.PointLight(0xb6f5ff, 0, 10, 2);
  impactLight.position.set(0, 0, 0);
  group.add(impactLight);

  scene.add(group);
  // Base colors stashed for charge-state tinting (lerped toward `strained`
  // each frame in updateLasgunCombat as state.lasgunCharge drops).
  return {
    group, core, glow, flash, impactFlash, muzzleLight, impactLight,
    baseCoreColor: new THREE.Color(0x9cf2ff),
    baseGlowColor: new THREE.Color(0x5ed3ff),
    baseFlashColor: new THREE.Color(0xc9fbff),
    baseImpactFlashColor: new THREE.Color(0xddfaff),
    baseMuzzleLightColor: new THREE.Color(0x9cf2ff),
    baseImpactLightColor: new THREE.Color(0xb6f5ff),
    strainedColor: new THREE.Color(0xff4a18),
  };
}
