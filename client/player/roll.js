import { poseCloak } from "./sand-cloak.js";
import { MathUtils, Group } from "three";
import { CONFIG } from "../config.js";

const duration = .48;
const turnLimit = .68;

export function tapControl(data, now) {
  if (now - data.controlTap <= 300) {
    data.rollQueued = true;
    data.controlTap = undefined;
  } else data.controlTap = now;
}

export function cancelRoll(data) {
  data.controlTap = undefined;
  data.rollQueued = false;
  data.rollPhase = 0;
}

export function stepRoll(player, camera, dt, eligible, keys, sprint) {
  const data = player.userData;
  data.rollCooldown = Math.max(0, (data.rollCooldown || 0) - dt);
  if (!eligible) {
    cancelRoll(data);
    return false;
  }
  const start = data.rollQueued && !data.rollCooldown;
  data.rollQueued = false;
  if (start) {
    const facing = camera.rotation.y + Math.PI;
    data.rollAxis = data.rollYaw = Math.atan2(Math.sin(facing), Math.cos(facing));
    data.rollSpeed = MathUtils.clamp(Math.hypot(data.velocity.x, data.velocity.z),
      24, CONFIG.playerSpeed * CONFIG.playerRunMultiplier);
    data.rollCooldown = duration + .32;
    data.rollPhase = 0;
    data.jumpBuffer = 0;
  } else if (!data.rollPhase) return false;

  const t = Math.min(1, data.rollPhase + dt / duration);
  // Turn a little with the view or strafe keys, without reversing a tumble.
  const side = Number(keys.KeyD) - Number(keys.KeyA);
  const turn = camera.rotation.y + Math.PI - data.rollAxis - side * .54;
  const yaw = data.rollAxis + MathUtils.clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -turnLimit, turnLimit);
  data.rollYaw = MathUtils.damp(data.rollYaw, yaw, 9, dt);
  player.rotation.y = data.rollYaw;

  // Push off immediately. Release into the next stride or coast to a stop.
  const exit = keys.KeyW && !keys.KeyS ? CONFIG.playerSpeed * (sprint ? CONFIG.playerRunMultiplier : 1) : 0;
  const speed = MathUtils.lerp(data.rollSpeed, exit, MathUtils.smoothstep(t, .42, 1));
  data.velocity.x = Math.sin(data.rollYaw) * speed;
  data.velocity.z = Math.cos(data.rollYaw) * speed;
  data.rollPhase = t < 1 ? t : 0;
  return t < 1;
}

// Rotate only the articulated figure around a tucked center. The camera,
// collision capsule, nameplate and shield stay upright at the feet.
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
  const tuck = MathUtils.smoothstep(Math.min(t, 1 - t), 0, .24);
  data.rollTuck = tuck;
  const angle = 2 * Math.PI * MathUtils.smoothstep(t, .08, .92);
  const center = 2.55 - data.crouchAmount * .95;
  pivot.rotation.set(angle, 0, -.18 * tuck);
  pivot.position.set(0, -center, -.35 * tuck).applyQuaternion(pivot.quaternion);
  pivot.position.y += center + .2 * tuck;
  pivot.position.z += .35 * tuck;
  poseCloak(figure, pivot);
}
