// Third-person camera and its obstruction checks.
import * as THREE from "three";
import { raycastWorldCollision } from "./collision.js";
import { CONFIG } from "./config.js";
import { CAMERA_BASE_FOV, camera, flight, player, wormBody } from "./main.js";
import { tempForward, tempRight, tempUp } from "./scratch.js";
import { glider, state, worm, wormRide } from "./state.js";
import { sampleGroundHeight, smoothstep } from "./terrain.js";

const tempCameraPos = new THREE.Vector3();
const tempCameraLook = new THREE.Vector3();
const tempCameraDir = new THREE.Vector3();
let cameraShoulderAmount = 0;
let cameraBoom = 1; // how far along the boom the camera sits (pulled in by obstructions)
let cameraLookY = null;
const tempCameraBoom = new THREE.Vector3();

let glideBlend = 0;
let glidePitch = 0;
const glideView = new THREE.PerspectiveCamera();

export function renderCamera() {
  if (glideBlend > 0.001) {
    glideView.copy(camera, false);
    glideView.rotation.x = THREE.MathUtils.lerp(camera.rotation.x, glidePitch, glideBlend);
    glideView.rotation.z = -glider.bank * 0.10 * glideBlend;
    return glideView;
  }
  // Grabbing a wall never takes over mouse or touch look.
  return camera;
}

function resolveCameraObstruction(origin, target, out = target) {
  tempCameraDir.subVectors(target, origin);
  const distance = tempCameraDir.length();
  if (distance <= 0.001) {
    out.copy(origin);
    return out;
  }

  tempCameraDir.divideScalar(distance);
  // Reuse the collision BVH instead of scanning the complete visual rock field.
  const hit = raycastWorldCollision(origin, tempCameraDir, distance, 0.24);

  if (!hit) {
    out.copy(target);
    return out;
  }

  out.copy(origin).addScaledVector(tempCameraDir, Math.max(0.85, hit.distance - 0.3));
  return out;
}

function updateDevourCamera(delta) {
  const isRecover = state.wormPhase === "recover";
  const progress = isRecover
    ? 1 - (state.wormTimer / CONFIG.wormRespawnDelayDuration)
    : 1 - (state.wormTimer / CONFIG.wormDevourDuration);
  const revealBlend = isRecover
    ? 1
    : smoothstep(THREE.MathUtils.clamp(
      (progress - CONFIG.wormDevourRevealStart) / (1 - CONFIG.wormDevourRevealStart),
      0,
      1
    ));
  const orbitAngle = (state.elapsed * CONFIG.wormDevourCameraOrbitSpeed) + 0.55 + (revealBlend * 0.22);
  const distance = THREE.MathUtils.lerp(
    CONFIG.wormDevourCameraDistance,
    CONFIG.wormDevourRevealDistance,
    revealBlend
  ) * (isRecover ? THREE.MathUtils.lerp(1, 1.08, progress) : 1);
  const height = THREE.MathUtils.lerp(
    CONFIG.wormDevourCameraHeight,
    CONFIG.wormDevourRevealHeight,
    revealBlend
  ) + (isRecover ? progress * 4 : 0);
  const focusHeight = THREE.MathUtils.lerp(
    CONFIG.wormDevourCameraFocusHeight,
    CONFIG.wormDevourRevealFocusHeight,
    revealBlend
  );

  tempCameraLook.copy(state.wormTarget);
  tempCameraLook.y += focusHeight + (Math.sin(progress * Math.PI) * (isRecover ? 1.2 : 2.4));

  tempCameraPos.set(
    state.wormTarget.x + (Math.cos(orbitAngle) * distance),
    state.wormTarget.y + height,
    state.wormTarget.z + (Math.sin(orbitAngle) * distance)
  );
  resolveCameraObstruction(tempCameraLook, tempCameraPos, tempCameraPos);

  const followAlpha = 1 - Math.exp(-CONFIG.wormDevourCameraSharpness * delta);
  camera.position.lerp(tempCameraPos, followAlpha);

  const camGroundY = sampleGroundHeight(camera.position.x, camera.position.z, camera.position.y);
  camera.position.y = Math.max(camera.position.y, camGroundY + 3.5);

  if (state.wormShake > 0.001) {
    const shakeScale = isRecover ? 0.12 : 0.18;
    camera.position.x += Math.sin(state.elapsed * 57) * state.wormShake * shakeScale;
    camera.position.y += Math.sin((state.elapsed * 79) + 0.6) * state.wormShake * (shakeScale * 0.58);
    camera.position.z += Math.cos((state.elapsed * 63) + 1.4) * state.wormShake * shakeScale;
  }

  camera.lookAt(tempCameraLook);
}

export function updateCameraRig(delta) {
  if (state.wormPhase === "devour" || state.wormPhase === "recover") {
    updateDevourCamera(delta);
    return;
  }

  camera.getWorldDirection(tempForward);
  tempForward.y = 0;
  if (tempForward.lengthSq() < 0.0001) tempForward.set(0, 0, -1);
  tempForward.normalize();

  // Orbit above the wing with room to see into the valley. Keep the
  // pointer-lock pitch untouched, including when the player lands.
  glideBlend = THREE.MathUtils.damp(glideBlend, glider.active ? 1 : 0, 5, delta);
  glidePitch = THREE.MathUtils.clamp(camera.rotation.x - 0.085 - glider.pitch * 0.22, -1.15, 0.2);
  const orbit = (0.11 - glidePitch) * glideBlend;
  const sideView = Math.abs(Math.sin(camera.rotation.y - glider.yaw));
  const radius = Math.max(25 + 6 * sideView + 3 * Math.abs(glider.bank), 23 / camera.aspect);
  const crouchAmount = player.userData.crouchAmount;
  // Pull back and up while riding so the whole worm is in view.
  wormRide.cam = THREE.MathUtils.damp(wormRide.cam, wormRide.active ? 1 : 0, 2.5, delta);
  const cameraHeight = THREE.MathUtils.lerp(CONFIG.cameraHeight, CONFIG.crouchCameraHeight, crouchAmount) + (wormRide.cam * 8) + (flight.cam * 9);
  const cameraDistance = THREE.MathUtils.lerp(CONFIG.cameraDistance, CONFIG.crouchCameraDistance, crouchAmount) + (wormRide.cam * 26) + (flight.cam * 30);
  // The camera tracks the player exactly on the ground plane. A lagging follow drifts by a
  // different amount each frame when frame times vary, which shows up as judder.
  if (cameraLookY === null || Math.abs(cameraLookY - player.position.y) > 12) cameraLookY = player.position.y;
  cameraLookY = THREE.MathUtils.damp(cameraLookY, player.position.y, 16, delta);
  tempCameraLook.copy(player.position);
  tempCameraLook.y = cameraLookY + THREE.MathUtils.lerp(cameraHeight, 6.5, glideBlend);
  tempCameraPos.copy(tempCameraLook);
  const distance = THREE.MathUtils.lerp(cameraDistance, radius, glideBlend);
  tempCameraPos.addScaledVector(tempForward, -distance * Math.cos(orbit));
  tempCameraPos.y += distance * Math.sin(orbit);
  // Keep the forward sightline clear of the cloak, including on touch screens.
  const shoulderTarget = 1.8 * (1 - wormRide.cam) * (1 - flight.cam) * (1 - glideBlend);
  cameraShoulderAmount = THREE.MathUtils.lerp(cameraShoulderAmount, shoulderTarget, 1 - Math.exp(-7 * delta));
  if (Math.abs(cameraShoulderAmount) > 0.001) {
    tempRight.crossVectors(tempForward, tempUp).normalize();
    tempCameraPos.addScaledVector(tempRight, cameraShoulderAmount);
  }
  // Only the boom length is smoothed: it shortens at once when something blocks the
  // view and eases back out afterwards.
  const boomLength = tempCameraPos.distanceTo(tempCameraLook);
  tempCameraBoom.subVectors(tempCameraPos, tempCameraLook);
  resolveCameraObstruction(tempCameraLook, tempCameraPos, tempCameraPos);
  let clearFraction = boomLength > 0.001 ? Math.min(1, tempCameraPos.distanceTo(tempCameraLook) / boomLength) : 1;
  // Check the whole boom, from the pilot out. A thin ridge can block
  // the view even when the far end is clear. Allow a fully compressed
  // boom when looking away from a vertical face instead of lifting the
  // camera onto the ledge above or rotating it around the player.
  const steps = Math.min(16, Math.ceil(boomLength * clearFraction));
  for (let step = 1; step <= steps; step++) {
    const fraction = clearFraction * step / steps;
    tempCameraPos.copy(tempCameraLook).addScaledVector(tempCameraBoom, fraction);
    const floor = Math.max(
      sampleGroundHeight(tempCameraPos.x, tempCameraPos.z, tempCameraPos.y) + 1.5,
      wormBody.topAt(tempCameraPos.x, tempCameraPos.z) + 3
    );
    if (tempCameraPos.y < floor) {
      clearFraction = clearFraction * (step - 1) / steps;
      break;
    }
  }
  cameraBoom = clearFraction < cameraBoom
    ? clearFraction
    : THREE.MathUtils.damp(cameraBoom, clearFraction, 5, delta);
  camera.position.copy(tempCameraLook).addScaledVector(tempCameraBoom, cameraBoom);

  const camGroundY = sampleGroundHeight(camera.position.x, camera.position.z, camera.position.y);
  camera.position.y = Math.max(camera.position.y, camGroundY + 1.5);
  // Never let the view dip inside the travelling worm.
  camera.position.y = Math.max(camera.position.y, wormBody.topAt(camera.position.x, camera.position.z) + 3);

  if (state.wormShake > 0.001) {
    camera.position.x += Math.sin(state.elapsed * 57) * state.wormShake * 0.38;
    camera.position.y += Math.sin((state.elapsed * 79) + 0.6) * state.wormShake * 0.18;
    camera.position.z += Math.cos((state.elapsed * 63) + 1.4) * state.wormShake * 0.38;
  }

  // Riding: the view shudders with the worm's speed and heaves with its body.
  if (wormRide.cam > 0.01) {
    const k = wormRide.cam * Math.min(1, Math.hypot(worm.velocity.x, worm.velocity.z) / 55);
    const e = state.elapsed;
    camera.position.x += (Math.sin(e * 31) + (Math.sin((e * 47.3) + 1.2) * 0.6)) * 0.07 * k;
    camera.position.y += ((Math.sin((e * 38) + 0.4) * 0.08) + (Math.sin(e * 1.9) * 0.5)) * k;
    camera.position.z += (Math.cos(e * 29) + (Math.cos((e * 43.1) + 0.7) * 0.6)) * 0.07 * k;
  }

  // Lasgun firing — sub-pixel camera vibration so the held beam feels weighty
  if (state.lasgunFiring) {
    camera.position.x += Math.cos(state.elapsed * 71) * 0.012;
    camera.position.y += Math.sin(state.elapsed * 87) * 0.015;
  }

  // Lasgun fire-start — brief FOV punch (sharp rise, fast decay)
  if (state.lasgunFovPunchTimer > 0) {
    const progress = state.lasgunFovPunchTimer / CONFIG.lasgunFovPunchDuration;
    const bump = Math.pow(progress, 1.5) * CONFIG.lasgunFovPunchAmount;
    camera.fov = CAMERA_BASE_FOV + bump;
    camera.updateProjectionMatrix();
  } else if (camera.fov !== CAMERA_BASE_FOV) {
    camera.fov = CAMERA_BASE_FOV;
    camera.updateProjectionMatrix();
  }
}
