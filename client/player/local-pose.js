import { foldGlider } from "./glider.js";
import { applyGliderPose } from "./glider-model.js";
import { climbState, getClimbStyle, isHolstered } from "./movement.js";
import { animateCharacter } from "./animation.js";
import { advanceLocalArms } from "./weapon-pose.js";
import { updateRidePose } from "../worms/worm-ride.js";
import { glider, state } from "../state.js";

export function updatePlayerArms(player, camera, delta) {
  advanceLocalArms(player, camera, state, isHolstered(), delta);
}

export function updateLocalPose(player, climbing, delta, wind, windGust) {
  const { velocity, grounded } = player.userData;
  const previousStep = animateCharacter(player, delta, {
    speed: Math.hypot(velocity.x, velocity.z), grounded,
    motion: {
      windX: wind.x, windZ: wind.y, gust: windGust,
      vx: velocity.x, vy: velocity.y, vz: velocity.z,
    },
    afterStride: updateRidePose,
    climbing: climbing.state.mode === "hands" || !!player.userData.shore,
    climbRate: climbState.rate,
    equipment: { holstered: isHolstered(), weapon: state.equippedWeapon },
    launcherKind: state.launcher.kind, glider,
  });
  glider.enabled = getClimbStyle() === "hands";
  if (!glider.enabled && glider.active) foldGlider();
  applyGliderPose(player, glider, delta);
  return previousStep;
}
