// On-foot projectile weapons share aim and muzzle alignment.
import { npcs } from "../missions/npcs.js";
import { cancelHarvest } from "../missions/spice.js";
import {
  tempForward, tempKnifeDir, tempLasgunAimPoint, tempMaulaOrigin,
} from "../scratch.js";
import { mp, remotePlayers, state } from "../state.js";
import { getWorldAimPoint, snapWeaponAim } from "./targeting.js";
import { getAllTrainingDummies } from "./training-dummies.js";
import { aimAndGetMuzzle } from "./muzzle.js";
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

  getWorldAimPoint(camera, tempLasgunAimPoint);
  const aimDist = snapWeaponAim(camera.position, tempForward, tempLasgunAimPoint, state.equippedWeapon, {
    npcs, dummies: getAllTrainingDummies(), shieldedDummies, remotePlayers,
  });
  if (!dart) {
    const hull = flight.hitTest(camera.position, tempLasgunAimPoint);
    const range = hull && !hull.craft.frame.parts ? hull.distance : aimDist;
    const distance = raptorWeapons.ordnance.aimDistance(tempForward, range);
    tempLasgunAimPoint.copy(camera.position).addScaledVector(tempForward, distance ?? range);
  }
  const muzzle = dart ? player.userData.maulaMuzzle
    : player.userData.armState.weapons[state.equippedWeapon].userData.muzzle;
  aimAndGetMuzzle(player, state.equippedWeapon, muzzle, tempLasgunAimPoint, tempMaulaOrigin);
  // Online the server fires from the body, several units behind the barrel.
  // Aim from there too, while keeping the flash on the animated muzzle.
  const origin = !dart && mp.connected
    ? ThopterKit.footOrigin(player.position, player.userData.crouching) : tempMaulaOrigin;
  const strikeDir = tempKnifeDir.subVectors(tempLasgunAimPoint, origin).normalize();
  weapon.fire(tempMaulaOrigin, strikeDir, raptorWeapons.ordnance);
  return true;
}
