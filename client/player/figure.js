// The walking figure each frame: stride, cloak sway, worm-riding, climbing and holster poses,
// the solved limbs and the glider. This runs on every world, so the character moves the same
// way wherever they stand. The caller supplies the wind, since each world has its own air.
import * as THREE from "three";
import { solveFigure } from "./arms.js";
import { foldGlider } from "./glider.js";
import { applyGliderPose } from "./glider-model.js";
import { climbState, getClimbStyle, isHolstered } from "./movement.js";
import { animateStride, applyClimbPose, applyHolster } from "./player-model.js";
import { glider, remotePlayers, state } from "../state.js";
import { updateRidePose } from "../worms/worm-ride.js";

// Returns the player's footfall count from before this frame's stride, so ground effects can
// tell when a boot has just come down.
export function poseFigures(player, climbingByHand, wind, delta) {
  const velocity = player.userData.velocity;
  const previousStep = Math.floor(player.userData.stride / Math.PI);
  animateStride(player, Math.hypot(velocity.x, velocity.z), Boolean(player.userData.grounded), delta, {
    windX: wind.x,
    windZ: wind.z,
    gust: wind.gust,
    vx: velocity.x,
    vy: velocity.y,
    vz: velocity.z,
  });
  updateRidePose(delta);
  applyClimbPose(player, climbingByHand, climbState.rate, delta);
  applyHolster(player, isHolstered(), state.equippedWeapon, state.launcher.kind);
  solveFigure(player, glider);
  glider.enabled = getClimbStyle() === "hands";
  if (!glider.enabled && glider.active) foldGlider();
  applyGliderPose(player, glider, delta);

  // Other Fremen wear the folded frame, and their wings open when the server says they glide.
  for (const rp of remotePlayers.values()) {
    const wing = rp.wing ??= { enabled: false, active: false, age: 0, spread: 0, bank: 0, pitch: 0, ridgeLift: 0, yaw: 0 };
    wing.enabled = rp.data.team === "fremen" && rp.mesh.visible && !rp.data.vehicle;
    wing.active = wing.enabled && Boolean(rp.data.gliding);
    wing.age = wing.active ? wing.age + delta : 0;
    wing.spread = THREE.MathUtils.smoothstep(wing.age, 0, 0.38);
    // Lean into the turn they are making.
    const turn = Math.atan2(Math.sin(rp.mesh.rotation.y - wing.yaw), Math.cos(rp.mesh.rotation.y - wing.yaw));
    wing.yaw = rp.mesh.rotation.y;
    const lean = wing.active && delta > 0 ? THREE.MathUtils.clamp(-turn / delta * 0.5, -0.62, 0.62) : 0;
    wing.bank = THREE.MathUtils.damp(wing.bank, lean, 4, delta);
    applyGliderPose(rp.mesh, wing, delta);
  }
  return previousStep;
}
