import { poseCloak } from "./sand-cloak.js";
import { CubicInterpolant, MathUtils, Group } from "three";
import { CONFIG } from "../config.js";

const duration = .52;

export function tapControl(player, now) {
  const data = player.userData;
  if (now - data.controlTap <= 300 && !data.rollCooldown && !data.rollQueued) {
    // Local +Z is forward. Keep the facing visible on the second press
    // even if the player orbits the camera before the next frame.
    data.rollYaw = player.rotation.y;
    data.rollQueued = true;
    data.controlTap = undefined;
  } else data.controlTap = now;
}

export function cancelRoll(data) {
  data.controlTap = undefined;
  data.rollQueued = false;
  data.rollPhase = 0;
}

// Remote visuals use the same clock as the local roll, staying within one
// movement sample of the server. If the last samples arrive together, finish
// the rise from the exit foot instead of snapping upright from the ground.
export function remoteRollPhase(previous, reported, dt) {
  if (!reported && !(previous >= .68)) return 0;
  const next = (previous || 0) + dt / duration;
  if (!reported) return next < 1 ? next : 0;
  const sample = CONFIG.moveInterval / duration;
  return MathUtils.clamp(next, reported - sample, Math.min(1, reported + sample));
}

export function stepRoll(player, dt, eligible, keys, sprint) {
  const data = player.userData;
  data.rollCooldown = Math.max(0, (data.rollCooldown || 0) - dt);
  if (!eligible) {
    cancelRoll(data);
    return false;
  }
  const start = data.rollQueued && !data.rollCooldown;
  data.rollQueued = false;
  if (start) {
    data.rollSpeed = Math.min(Math.hypot(data.velocity.x, data.velocity.z),
      CONFIG.playerSpeed * CONFIG.playerRunMultiplier);
    data.rollCooldown = duration + .32;
    data.rollPhase = 0;
    data.jumpBuffer = 0;
  } else if (!data.rollPhase) return false;

  const t = Math.min(1, data.rollPhase + dt / duration);
  player.rotation.y = data.rollYaw;

  // Push off immediately. Release into the next stride or coast to a stop.
  const moving = !!keys.KeyW !== !!keys.KeyS || !!keys.KeyA !== !!keys.KeyD;
  const exit = moving ? CONFIG.playerSpeed * (sprint ? CONFIG.playerRunMultiplier : 1) : 0;
  const push = MathUtils.lerp(Math.max(9, data.rollSpeed), Math.max(23, data.rollSpeed), MathUtils.smoothstep(t, 0, .22));
  const speed = MathUtils.lerp(push, exit, MathUtils.smoothstep(t, .48, .98));
  data.velocity.x = Math.sin(data.rollYaw) * speed;
  data.velocity.z = Math.cos(data.rollYaw) * speed;
  data.rollPhase = t < 1 ? t : 0;
  return t < 1;
}

// Pelvis pitch, bank, height and fore/aft offset. Drop into a split stance,
// take the load on the right shoulder, cross the pack and step out on the left.
const arc = new CubicInterpolant(
  [0, .14, .24, .33, .40, .46, .52, .59, .65, .72, .84, 1], [
    0,      0,    2.49, 0,
     .24,   .06,  1.46, -.42,
     .67,   .18,  1.5,  -.67,
    1.36,   .54,  1.92, -.65,
    1.99,   .78,  1.83, -.16,
    2.61,   .73,  1.75,  .23,
    3.32,   .42,  1.49,  .59,
    4.13,  -.05,   .74,  .59,
    4.74,  -.21,   .46,  .4,
    5.41,  -.22,   .63,  .05,
    6.02,  -.06,  1.16, -.38,
    2 * Math.PI, 0, 2.49, 0,
  ], 4);

export function rollFold(phase) {
  return phase ? MathUtils.smoothstep(Math.min(phase, 1 - phase), 0, .2) : 0;
}

// Leave the camera, collision capsule, nameplate and shield upright.
export function poseRoll(figure) {
  const data = figure.userData;
  const t = data.deathBody ? 0 : data.rollPhase || 0;
  if (!t && !data.cloakUntil && !data.rollPivot) return;
  if (!data.rollPivot) {
    const pivot = data.rollPivot = new Group();
    figure.add(pivot);
    pivot.add(data.pelvis, data.upperBody, data.head, data.legRig.rig, data.armState.rig);
  }
  const pivot = data.rollPivot;
  data.rollTuck = rollFold(t);
  pivot.rotation.set(0, 0, 0);
  pivot.position.set(0, 0, 0);
  if (t) {
    const [pitch, bank, height, forward] = arc.evaluate(t);
    const hip = data.pelvis.position;
    const turn = t < .5 ? pitch * data.rollTuck : MathUtils.lerp(2 * Math.PI, pitch, data.rollTuck);
    pivot.rotation.set(turn, 0, bank * data.rollTuck, "ZXY");
    pivot.position.copy(hip).applyQuaternion(pivot.quaternion).negate();
    pivot.position.y += MathUtils.lerp(hip.y, height, data.rollTuck);
    pivot.position.z += MathUtils.lerp(hip.z, forward, data.rollTuck);
  }
  poseCloak(figure, pivot);
}
