import * as THREE from "three";
import { animateStride, applyClimbPose, applyHolster, updateCrouch } from "./player-model.js";
import { advanceArms, solveFigure } from "./arms.js";
import { remoteArmInput } from "./weapon-pose.js";
import { remoteRollPhase } from "./roll.js";
import { fitCloak } from "./sand-cloak.js";
import { updateRemoteGlider } from "./glider-model.js";

// Final pose order for every planet. Local arms already advanced before combat.
export function animateCharacter(figure, delta, {
  speed, grounded, motion, riding, afterStride, climbing, climbRate,
  arms, equipment = arms, launcherKind, glider,
}) {
  const previousStep = Math.floor(figure.userData.stride / Math.PI);
  if (!riding) animateStride(figure, speed, grounded, delta, motion);
  afterStride?.(delta);
  applyClimbPose(figure, climbing, climbRate, delta);
  applyHolster(figure, equipment.holstered, equipment.weapon, launcherKind);
  if (arms) advanceArms(figure, arms, delta);
  solveFigure(figure, glider);
  return previousStep;
}

// Markers and heading interpolation need the new stance before the mesh moves.
export function prepareRemotePose(rp, delta, riding, groundHeight, createSandPatch) {
  rp.mesh.rotation.x = 0;
  rp.mesh.userData.swimming = !!rp.data.swimming;
  rp.mesh.userData.sailing = !!rp.data.boatId;
  const onFoot = !rp.data.vehicle && !riding && !rp.data.boatId && !rp.data.swimming;
  const rolling = onFoot && !rp.data.climbing && !rp.data.gliding && !rp.data.cloakMs
    ? remoteRollPhase(rp.mesh.userData.rollPhase, rp.data.rollPhase, delta) : 0;
  rp.mesh.userData.rollPhase = rolling;
  updateCrouch(rp.mesh, Boolean(rolling || (onFoot && rp.data.crouching)), delta);
  fitCloak(rp.mesh, groundHeight, createSandPatch);
  return rolling;
}

export function updateRemotePose(rp, delta, motion, { riding, onHull, launcherKind, onSwing } = {}) {
  const moved = Math.hypot(motion.vx, motion.vz);
  const vertical = Math.abs(motion.vy);
  rp.walkSpeed = THREE.MathUtils.damp(rp.walkSpeed ?? 0, Math.min(moved, 30), 12, delta);
  const arms = remoteArmInput(rp, delta, onSwing);
  animateCharacter(rp.mesh, delta, {
    speed: rp.walkSpeed, grounded: onHull || vertical <= 14, motion, riding,
    climbing: Boolean(rp.data.climbing), climbRate: Math.min(1, (moved + vertical) / 6),
    arms, launcherKind,
  });
  updateRemoteGlider(rp, delta);
}
