// Lasgun firing, targeting, damage and charge.
import * as THREE from "three";
import { getWorldCollisionHitNormal, raycastWorldCollision } from "../world/collision.js";
import { CONFIG } from "../config.js";
import { getWorldAimPoint, segmentHitsSphere } from "./targeting.js";
import {
  camera, controls, flight, player, sfx,
  shieldedDummies, thumper,
} from "../main.js";
import { getAllTrainingDummies } from "./training-dummies.js";
import { isHolstered } from "../player/movement.js";
import { sendMoveUpdate } from "../multiplayer/connection.js";
import { emitNoiseImpulse } from "../worms/noise.js";
import { npcs } from "../missions/npcs.js";
import { bodyCenter } from "../player/player-model.js";
import {
  tempForward, tempKnifeDir, tempKnifeOffset, tempLasgunAimPoint, tempMaulaOrigin,
  tempProjectileCenter, tempSupportNormal,
} from "../scratch.js";
import { cutLasgun, triggerHoltzmanDetonation } from "../shield.js";
import { cancelHarvest } from "../missions/spice.js";
import { mp, remotePlayers, state } from "../state.js";
import { hitTarget, triggerRemoteShieldBlockFeedback } from "../targets.js";
import { setThumperActive } from "../worms/thumper.js";
import { aimAndGetMuzzle } from "./weapon-pose.js";
import { broadcastWormRadio } from "../worms/worm.js";

const tempLasgunImpact = new THREE.Vector3();
const tempLasgunEnd = new THREE.Vector3();

export function tryLasgunAttack() {
  if (
    state.paused || state.pvpDead || performance.now() < state.lasgunLockUntil ||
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

export function updateLasgunBeam(delta, hitRock) {
  // Lasgun charge recharge when not firing
  if (!state.lasgunFiring) {
    state.lasgunCharge = Math.min(1, state.lasgunCharge + delta * CONFIG.lasgunRechargeRate);
    return;
  }

  // Stop conditions
  if (state.paused || !controls.isLocked || state.equippedWeapon !== "lasgun" ||
      state.wormPhase === "devour" || state.wormPhase === "recover" ||
      state.holtzmanDeathTimer > 0 || state.pvpDead || flight.piloting || isHolstered()) {
    state.lasgunFiring = false;
    sfx.lasgunHum.stop();
    return;
  }

  state.lasgunCharge = Math.max(0, state.lasgunCharge - delta * CONFIG.lasgunDrainRate);
  if (state.lasgunCharge <= 0) {
    state.lasgunFiring = false;
    broadcastWormRadio("Lasgun power depleted.");
    sfx.lasgunHum.stop();
    return;
  }

  // Strain effect — pitch hum darker as charge dies
  sfx.lasgunHum.setCharge(state.lasgunCharge);

  // Screen-space aim: cast from camera to world point, fire from muzzle toward it
  const aimPoint = getWorldAimPoint(camera, tempLasgunAimPoint);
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
      if (rp.dead || rp.data.vehicle) continue;
      bodyCenter(rp.mesh, tempProjectileCenter);
      const tB = tempKnifeOffset.subVectors(tempProjectileCenter, camera.position).dot(tempForward);
      if (tB >= 0.5 && tB < lasgunAimDist) {
        tempKnifeDir.copy(camera.position).addScaledVector(tempForward, tB);
        if (tempKnifeDir.distanceTo(tempProjectileCenter) < 1.4 + 1.2) {
          lasgunAimDist = tB; aimPoint.copy(tempProjectileCenter);
        }
      }
      rp.mesh.userData.headAnchor.getWorldPosition(tempProjectileCenter);
      const tH = tempKnifeOffset.subVectors(tempProjectileCenter, camera.position).dot(tempForward);
      if (tH >= 0.5 && tH < lasgunAimDist) {
        tempKnifeDir.copy(camera.position).addScaledVector(tempForward, tH);
        if (tempKnifeDir.distanceTo(tempProjectileCenter) < 0.55 + 1.0) {
          lasgunAimDist = tH; aimPoint.copy(tempProjectileCenter);
        }
      }
    }
  player.rotation.y = Math.atan2(tempForward.x, tempForward.z);
  const origin = aimAndGetMuzzle(player.userData.lasgunMuzzle, aimPoint, tempMaulaOrigin);
  const strikeDir = tempKnifeDir.subVectors(aimPoint, origin).normalize();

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

  // Remote players, with the head following the animated stance.
  for (const [, rp] of remotePlayers) {
    if (rp.dead || rp.data.vehicle) continue;
    if (rp.data.shieldActive) {
      bodyCenter(rp.mesh, tempProjectileCenter);
      if (segmentHitsSphere(origin, tempLasgunEnd, tempProjectileCenter, 1.4 + 0.25)) {
        const d = origin.distanceTo(tempProjectileCenter);
        if (d < bestDistance) { bestDistance = d; bestType = "shielded_remote"; bestHeadshot = false; bestShieldedRemote = rp; }
      }
      rp.mesh.userData.headAnchor.getWorldPosition(tempProjectileCenter);
      if (segmentHitsSphere(origin, tempLasgunEnd, tempProjectileCenter, 0.55 + 0.25)) {
        const d = origin.distanceTo(tempProjectileCenter);
        if (d < bestDistance) { bestDistance = d; bestType = "shielded_remote"; bestHeadshot = true; bestShieldedRemote = rp; }
      }
      continue;
    }
    bodyCenter(rp.mesh, tempProjectileCenter);
    if (segmentHitsSphere(origin, tempLasgunEnd, tempProjectileCenter, 1.4 + 0.9)) {
      const d = origin.distanceTo(tempProjectileCenter);
      if (d < bestDistance) { bestDistance = d; bestType = "remote"; bestHeadshot = false; bestRemoteId = rp.data.id; }
    }
    rp.mesh.userData.headAnchor.getWorldPosition(tempProjectileCenter);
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
    hitTarget(bestDummy, 0.35, CONFIG.lasgunDPS * delta, { continuous: true, deathKind: "lasgun", deathOrigin: player.position });
  } else if (bestType && bestType.startsWith("npc:")) {
    const ni = parseInt(bestType.slice(4));
    hitTarget(npcs[ni], 0.4, CONFIG.lasgunDPS * delta, { continuous: true, deathKind: "lasgun", deathOrigin: player.position });
  } else if (bestType === "raptor") {
    if (mp.connected && bestCraft.shield.active) cutLasgun();
    flight.strike(bestCraft, "lasgun", CONFIG.lasgunDPS * delta);
  } else if (bestType === "remote" && bestRemoteId) {
      // Server damage is time-based, so ~20 Hz loses nothing and stays under its rate limit.
      const nowMs = performance.now();
      if (nowMs - mp.lastLasgunHitAt >= 50) {
        mp.lastLasgunHitAt = nowMs;
        sendMoveUpdate();
        mp.emit("hitPlayer", { targetId: bestRemoteId, attackType: "lasgun" });
      }
  } else if (bestType === "shielded" || bestType === "shielded_npc") {
    const target = bestType === "shielded" ? bestShieldedDummy : bestShieldedNpc;
    target.shieldHitFlash = 1;
    triggerHoltzmanDetonation(target.group.position);
  } else if (bestType === "shielded_remote" && bestShieldedRemote) {
    triggerRemoteShieldBlockFeedback(bestShieldedRemote, bestShieldedRemote.mesh.position);
    cutLasgun();
    sendMoveUpdate();
    mp.emit("hitPlayer", { targetId: bestShieldedRemote.data.id, attackType: "lasgun" });
  }

  // Rock impact FX
  if (bestType === null && rockHit) {
    state.lasgunRockHitTimer = Math.max(0, state.lasgunRockHitTimer - delta);
    if (state.lasgunRockHitTimer <= 0) {
      const hitNormal = getWorldCollisionHitNormal(rockHit, tempSupportNormal);
      hitRock(tempLasgunEnd, hitNormal);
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
  if (state.equippedWeapon !== "lasgun" || isHolstered() || flight.piloting) {
    state.lasgunBeamTimer = state.lasgunSpinUpTimer = state.lasgunFovPunchTimer = 0;
  }
}
