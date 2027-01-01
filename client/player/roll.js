import { poseCloak } from "./sand-cloak.js";
import { Group, MathUtils, Vector3 } from "three";

const duration = .62;
const forward = new Vector3();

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

export function stepRoll(player, camera, dt, eligible) {
  const data = player.userData;
  data.rollCooldown = Math.max(0, (data.rollCooldown || 0) - dt);
  if (!eligible) {
    cancelRoll(data);
    return false;
  }
  const start = data.rollQueued && !data.rollCooldown;
  data.rollQueued = false;
  if (start) {
    camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() < .0001) return false;
    forward.normalize();
    data.rollYaw = Math.atan2(forward.x, forward.z);
    data.rollCooldown = duration + .5;
    data.rollPhase = 0;
    data.jumpBuffer = 0;
  } else if (!data.rollPhase) return false;
  data.rollPhase = Math.min(1, data.rollPhase + dt / duration);
  if (data.rollPhase >= 1) {
    data.rollPhase = 0;
    data.velocity.x = data.velocity.z = 0;
    return false;
  }
  player.rotation.y = data.rollYaw;
  const speed = 22 * Math.sin(Math.PI * data.rollPhase);
  data.velocity.x = Math.sin(data.rollYaw) * speed;
  data.velocity.z = Math.cos(data.rollYaw) * speed;
  return true;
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
