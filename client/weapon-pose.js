// Turns game state into arm poses (arms.js) for the player and for other players, and finds
// where shots leave the weapon.
import * as THREE from "three";
import { advanceArms, solveFigure } from "./arms.js";
import { raycastWorldCollision } from "./collision.js";
import { CONFIG } from "./config.js";
import { triggerKnifeSlash } from "./knife.js";
import { camera, player, sfx } from "./main.js";
import { isHolstered } from "./movement.js";
import { state } from "./state.js";

const RAISE_HOLD = 1.1; // seconds the pistol stays up after a shot
const AIM_FAR = 60;
const aimPoint = new THREE.Vector3();
const chest = new THREE.Vector3();
const span = new THREE.Vector3();
let raiseHold = 0;

const recoilAt = (secondsLeft) => Math.pow(Math.max(0, secondsLeft) / CONFIG.maulaFireDuration, 0.7);
const reloadAt = (secondsLeft) => (secondsLeft > 0 ? 1 - (secondsLeft / CONFIG.maulaReloadDuration) : 0);

export function updatePlayerArms(delta) {
  raiseHold = Math.max(0, raiseHold - delta);
  // While the beam is on, lasgun.js sets the exact point it is burning.
  if (!state.lasgunFiring) camera.getWorldDirection(aimPoint).multiplyScalar(AIM_FAR).add(camera.position);
  advanceArms(player, {
    weapon: state.equippedWeapon,
    holstered: isHolstered(),
    raised: state.lasgunFiring || raiseHold > 0,
    swing: 1 - (state.knifeCooldown / CONFIG.knifeCooldown),
    recoil: recoilAt(state.maulaFireTimer),
    reload: reloadAt(state.maulaReloadTimer),
    aim: aimPoint,
  }, delta);
  solveFigure(player);
}

// Points the weapon at `target` now and returns where the shot starts. If the target or a rock
// is nearer than the muzzle, the shot starts at the chest so it cannot begin behind them.
export function aimAndGetMuzzle(muzzle, target, out) {
  raiseHold = RAISE_HOLD;
  aimPoint.copy(target);
  const arms = player.userData.armState;
  // A key change and a click can arrive before the next animation frame.
  arms.weapon = state.equippedWeapon;
  arms.raise = 1;
  arms.stow = 0;
  arms.hasAim = true;
  arms.aim.copy(target);
  solveFigure(player);
  muzzle.getWorldPosition(out);
  player.userData.upperBody.localToWorld(chest.set(0, 0.75, 0));
  span.subVectors(out, chest);
  const length = span.length();
  span.divideScalar(length);
  if (chest.distanceTo(target) < length + 0.3 || raycastWorldCollision(chest, span, length, 0)) out.copy(chest);
  return out;
}

// ── Other players ──
export function noteRemoteShot(rp, darts) {
  rp.fireTimer = CONFIG.maulaFireDuration;
  rp.raiseHold = RAISE_HOLD;
  rp.reloadTimer = darts === 0 ? 0 : CONFIG.maulaReloadDuration;
}

export function updateRemoteArms(rp, delta) {
  const { data } = rp;
  // `swing` counts a player's knife swings; a change means a new one.
  if (rp.lastSwing !== undefined && data.swing !== rp.lastSwing) {
    rp.swingTime = 0;
    if (data.equipped === "knife") {
      triggerKnifeSlash(rp.mesh);
      const dist = player.position.distanceTo(rp.mesh.position);
      if (dist < 30 && sfx?.knifeSwing) {
        sfx.knifeSwing.play({ volumeMultiplier: 0.85 * (1 - (dist / 30)) });
      }
    }
  }
  rp.lastSwing = data.swing;
  rp.swingTime = (rp.swingTime ?? CONFIG.knifeCooldown) + delta;
  rp.fireTimer = Math.max(0, (rp.fireTimer ?? 0) - delta);
  rp.raiseHold = Math.max(0, (rp.raiseHold ?? 0) - delta);
  rp.reloadTimer = data.equipped === "maula" ? Math.max(0, (rp.reloadTimer ?? 0) - delta) : 0;

  const beam = data.beamEnd;
  const pitch = Number(data.aimPitch) || 0;
  const yaw = Number.isFinite(data.aimYaw) ? data.aimYaw : (data.rotY ?? 0);
  if (beam) aimRemote.set(beam.x, beam.y, beam.z);
  else {
    aimRemote.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
      .multiplyScalar(AIM_FAR).add(rp.mesh.position);
    aimRemote.y += 3.3;
  }
  advanceArms(rp.mesh, {
    weapon: data.equipped,
    holstered: Boolean(data.holstered),
    raised: Boolean(beam) || rp.raiseHold > 0,
    swing: rp.swingTime / CONFIG.knifeCooldown,
    recoil: recoilAt(rp.fireTimer),
    reload: reloadAt(rp.reloadTimer),
    aim: aimRemote,
  }, delta);
  solveFigure(rp.mesh);
}
const aimRemote = new THREE.Vector3();
