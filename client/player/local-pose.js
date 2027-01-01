import { foldGlider } from "./glider.js";
import { applyGliderPose } from "./glider-model.js";
import { climbState, getClimbStyle, isHolstered } from "./movement.js";
import { solveFigure } from "./arms.js";
import { animateStride, applyClimbPose, applyHolster } from "./player-model.js";
import { updateRidePose } from "../worms/worm-ride.js";
import { glider, state } from "../state.js";

// Walking, weapon grips and cloth belong to the player on every planet.
export function updateLocalPose(player, climbing, delta, wind, windGust) {
  const { velocity, grounded } = player.userData;
  const previousStep = Math.floor(player.userData.stride / Math.PI);
  const groundSpeed = Math.hypot(velocity.x, velocity.z);
  animateStride(player, groundSpeed, grounded, delta, {
    windX: wind.x,
    windZ: wind.y,
    gust: windGust,
    vx: velocity.x,
    vy: velocity.y,
    vz: velocity.z,
  });
  updateRidePose(delta);
  applyClimbPose(player, climbing.state.mode === "hands" || !!player.userData.shore, climbState.rate, delta);
  applyHolster(player, isHolstered(), state.equippedWeapon, state.launcher.kind);
  solveFigure(player, glider);
  glider.enabled = getClimbStyle() === "hands";
  if (!glider.enabled && glider.active) foldGlider();
  applyGliderPose(player, glider, delta);
  return previousStep;
}
