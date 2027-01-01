// On-foot projectile weapons share aim and muzzle alignment.
import { CONFIG } from "../config.js";
import { npcs } from "../missions/npcs.js";
import { cancelHarvest } from "../missions/spice.js";
import { bodyCenter } from "../player/player-model.js";
import {
  tempForward, tempKnifeDir, tempKnifeOffset, tempLasgunAimPoint, tempMaulaOrigin, tempProjectileCenter,
} from "../scratch.js";
import { mp, remotePlayers, state } from "../state.js";
import { getWorldAimPoint } from "./targeting.js";
import { getAllTrainingDummies } from "./training-dummies.js";
import { aimAndGetMuzzle } from "./weapon-pose.js";
import * as launcher from "./launcher.js";
import * as maula from "./maula.js";
import * as rifle from "./rifle.js";

export const projectileWeapons = { launcher, maula, rifle };

export function tryProjectileAttack({ camera, controls, flight, player, raptorWeapons, shieldedDummies }) {
  if (
    state.paused ||
    !controls.isLocked ||
    state.wormPhase === "devour" ||
    state.wormPhase === "recover" ||
    state.holtzmanDeathTimer > 0 || state.pvpDead
  ) {
    return false;
  }
  const weapon = projectileWeapons[state.equippedWeapon];
  if (!weapon || !weapon.canFire()) return false;
  const dart = weapon === maula;

  cancelHarvest();

  // Face the shot before the arms aim, so the muzzle is where it will be drawn.
  camera.getWorldDirection(tempForward);
  player.rotation.y = Math.atan2(tempForward.x, tempForward.z);

  // Find aim point: terrain/rock from camera ray, then snap to any NPC whose
  // hitbox the ray passes through — so muzzle offset never causes a miss.
  getWorldAimPoint(camera, tempLasgunAimPoint);
  let aimDist = tempLasgunAimPoint.distanceTo(camera.position);
  const checkNpcAim = (pivot, radius) => {
    pivot.getWorldPosition(tempProjectileCenter);
    const t = tempKnifeOffset.subVectors(tempProjectileCenter, camera.position).dot(tempForward);
    if (t < 0.5 || t >= aimDist) return;
    tempKnifeDir.copy(camera.position).addScaledVector(tempForward, t);
    if (tempKnifeDir.distanceTo(tempProjectileCenter) < radius + 0.3) {
      aimDist = t;
      tempLasgunAimPoint.copy(tempKnifeDir);
    }
  };
  for (const npc of npcs) {
    if (npc.dead) continue;
    checkNpcAim(npc.headDot, npc.headHitRadius);
    checkNpcAim(npc.targetPivot, npc.bodyHitRadius);
  }
  for (const dummy of getAllTrainingDummies()) {
    if (!dummy || dummy.dead) continue;
    checkNpcAim(dummy.headDot, CONFIG.trainingDummyHeadRadius);
    checkNpcAim(dummy.targetPivot, CONFIG.trainingDummyHitRadius);
  }
  if (!dart) {
    for (const dummy of shieldedDummies) {
      if (!dummy.dead) checkNpcAim(dummy.targetPivot, CONFIG.trainingDummyHitRadius);
    }
  }
  for (const [, rp] of remotePlayers) {
    if (rp.dead || rp.data.vehicle) continue;
    bodyCenter(rp.mesh, tempProjectileCenter);
    const tB = tempKnifeOffset.subVectors(tempProjectileCenter, camera.position).dot(tempForward);
    if (tB >= 0.5 && tB < aimDist) {
      tempKnifeDir.copy(camera.position).addScaledVector(tempForward, tB);
      if (tempKnifeDir.distanceTo(tempProjectileCenter) < 1.4 + 0.3) {
        aimDist = tB; tempLasgunAimPoint.copy(tempKnifeDir);
      }
    }
    rp.mesh.userData.headAnchor.getWorldPosition(tempProjectileCenter);
    const tH = tempKnifeOffset.subVectors(tempProjectileCenter, camera.position).dot(tempForward);
    if (tH >= 0.5 && tH < aimDist) {
      tempKnifeDir.copy(camera.position).addScaledVector(tempForward, tH);
      if (tempKnifeDir.distanceTo(tempProjectileCenter) < 0.55 + 0.3) {
        aimDist = tH; tempLasgunAimPoint.copy(tempKnifeDir);
      }
    }
  }
  if (!dart) {
    const hull = flight.hitTest(camera.position, tempLasgunAimPoint);
    const range = hull && !hull.craft.frame.parts ? hull.distance : aimDist;
    const distance = raptorWeapons.ordnance.aimDistance(tempForward, range);
    tempLasgunAimPoint.copy(camera.position).addScaledVector(tempForward, distance ?? range);
  }
  const muzzle = dart ? player.userData.maulaMuzzle
    : player.userData.armState.weapons[state.equippedWeapon].userData.muzzle;
  aimAndGetMuzzle(muzzle, tempLasgunAimPoint, tempMaulaOrigin);
  // Online the server fires from the body, several units behind the barrel.
  // Aim from there too, while keeping the flash on the animated muzzle.
  const origin = !dart && mp.connected
    ? ThopterKit.footOrigin(player.position, player.userData.crouching) : tempMaulaOrigin;
  const strikeDir = tempKnifeDir.subVectors(tempLasgunAimPoint, origin).normalize();
  weapon.fire(tempMaulaOrigin, strikeDir, raptorWeapons.ordnance);
  return true;
}
