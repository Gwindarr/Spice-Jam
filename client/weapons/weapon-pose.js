// Turns game state into arm poses (arms.js) for the player and for other players, and finds
// where shots leave the weapon.
import * as THREE from "three";
import { advanceArms, solveFigure } from "../player/arms.js";
import { raycastWorldCollision } from "../world/collision.js";
import { CONFIG } from "../config.js";
import { camera, player, sfx } from "../main.js";
import { isHolstered } from "../player/movement.js";
import { state } from "../state.js";

const RAISE_HOLD = 1.1;
const SETTLE = { rifle: .19, launcher: .37, maula: .23 };
const AIM_FAR = 60;
const aimPoint = new THREE.Vector3();
const chest = new THREE.Vector3();
const span = new THREE.Vector3();

// One clock per figure, shared by the firing pose and the muzzle effects.
// The rifle must return to battery before the next round, even in a burst.
function advanceShot(figure, weapon, holstered, delta) {
  const arms = figure.userData.armState;
  if (holstered || arms.shotWeapon !== weapon) arms.shotWeapon = null;
  if (!arms.shotWeapon) return { raised: false, recoil: 0 };
  arms.shotAge += delta;
  const age = arms.shotAge;
  const recoil = SETTLE[weapon] ? 1 - THREE.MathUtils.smoothstep(age, .02, SETTLE[weapon]) : 0;
  return { raised: age < RAISE_HOLD, recoil };
}

// Bring the centre of the stroke into the existing contact window. Keep
// the four paths and the full recovery, including on the observing client.
export function swingPhase(elapsed) {
  const contact = CONFIG.knifeDuration * .2;
  return elapsed < contact ? .2 * elapsed / contact
    : Math.min(1, .2 + .8 * (elapsed - contact) / (CONFIG.knifeCooldown - contact));
}

const reloadAt = (secondsLeft) => (secondsLeft > 0 ? 1 - (secondsLeft / CONFIG.maulaReloadDuration) : 0);

export function updatePlayerArms(delta) {
  const holstered = isHolstered();
  const shot = advanceShot(player, state.equippedWeapon, holstered, delta);
  // While the beam is on, lasgun.js sets the exact point it is burning.
  if (!state.lasgunFiring) camera.getWorldDirection(aimPoint).multiplyScalar(AIM_FAR).add(camera.position);
  advanceArms(player, {
    weapon: state.equippedWeapon,
    holstered,
    raised: state.lasgunFiring || shot.raised,
    swing: swingPhase(CONFIG.knifeCooldown - state.knifeCooldown),
    swingId: state.knifeSwings,
    recoil: shot.recoil,
    reload: reloadAt(state.maulaReloadTimer),
    aim: aimPoint,
  }, delta);
  solveFigure(player);
}

// Solve the pre-kick pose now, including when a weapon change and a click
// arrive in the same frame. A previous shot must never steer the next one.
function aimWeapon(figure, weapon, target) {
  const arms = figure.userData.armState;
  arms.weapon = weapon;
  arms.shotWeapon = weapon;
  arms.shotAge = 0;
  arms.raise = 1;
  arms.draw = arms.stow = arms.recoil = arms.reload = 0;
  arms.hasAim = true;
  arms.aim.copy(target);
  solveFigure(figure);
}

// Start at the chest if a target or rock is closer than the end of the gun.
export function aimAndGetMuzzle(muzzle, target, out) {
  aimPoint.copy(target);
  aimWeapon(player, state.equippedWeapon, target);
  muzzle.getWorldPosition(out);
  player.userData.upperBody.localToWorld(chest.set(0, 0.75, 0));
  span.subVectors(out, chest);
  const length = span.length();
  span.divideScalar(length);
  if (chest.distanceTo(target) < length + 0.3 || raycastWorldCollision(chest, span, length, 0)) out.copy(chest);
  return out;
}

// ── Other players ──
export function noteRemoteShot(rp, weapon, direction, out, darts = 0) {
  rp.reloadTimer = darts > 0 ? CONFIG.maulaReloadDuration : 0;
  aimRemote.copy(rp.mesh.position).addScaledVector(direction, AIM_FAR);
  aimRemote.y += 3.3;
  aimWeapon(rp.mesh, weapon, aimRemote);
  rp.mesh.userData.armState.weapons[weapon].userData.muzzle?.getWorldPosition(out);
}

export function updateRemoteArms(rp, delta) {
  const { data } = rp;
  // `swing` counts a player's knife swings; a change means a new one.
  if (rp.lastSwing !== undefined && data.swing !== rp.lastSwing) {
    rp.swingTime = 0;
    if (data.equipped === "knife") {
      const dist = player.position.distanceTo(rp.mesh.position);
      if (dist < 30 && sfx?.knifeSwing) {
        sfx.knifeSwing.play({ volumeMultiplier: 0.85 * (1 - (dist / 30)) });
      }
    }
  }
  rp.lastSwing = data.swing;
  rp.swingTime = (rp.swingTime ?? CONFIG.knifeCooldown) + delta;
  const shot = advanceShot(rp.mesh, data.equipped, data.holstered, delta);
  rp.reloadTimer = data.equipped === "maula" ? Math.max(0, (rp.reloadTimer ?? 0) - delta) : 0;

  const beam = data.equipped === "lasgun" && !data.holstered && data.beamEnd;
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
    raised: Boolean(beam) || shot.raised,
    swing: swingPhase(rp.swingTime),
    swingId: data.swing,
    recoil: shot.recoil,
    reload: reloadAt(rp.reloadTimer),
    aim: aimRemote,
  }, delta);
  solveFigure(rp.mesh);
}
const aimRemote = new THREE.Vector3();
