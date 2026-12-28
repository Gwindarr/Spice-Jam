// Third-person camera and its obstruction checks.
import * as THREE from "three";
import { raycastWorldCollision } from "./collision.js";
import { CONFIG } from "./config.js";
import { CAMERA_BASE_FOV, camera, climbing, flight, player, wormBody } from "./main.js";
import { tempForward, tempRight, tempUp } from "./scratch.js";
import { glider, state, worm, wormRide } from "./state.js";
import { sampleGroundHeight, smoothstep } from "./terrain.js";

const tempCameraPos = new THREE.Vector3();
const tempCameraLook = new THREE.Vector3();
const tempCameraDir = new THREE.Vector3();
let cameraShoulderAmount = 0;
let cameraBoom = 1;
let cameraLookY = null;
let cameraPitchAssist = 0;
let cameraDrop = 0;
let cameraFall = 0;
const tempCameraBoom = new THREE.Vector3();
const tempCameraProbe = new THREE.Vector3();
const tempDown = new THREE.Vector3(0, -1, 0);

// On the way down the normal chase camera would be buried behind the
// climber. Swing out along the face for rendering only, so the player's
// heading (including touch look) is unchanged when they reach the shelf.
const cliffView = new THREE.PerspectiveCamera();
const cliffOffset = new THREE.Vector3();
let cliffBlend = 0;
let glideBlend = 0;
let glidePitch = 0;
const glideView = new THREE.PerspectiveCamera();

export function renderCamera() {
  if (glideBlend > 0.001 && cliffBlend < 0.001) {
    glideView.copy(camera, false);
    glideView.rotation.x = THREE.MathUtils.lerp(camera.rotation.x, glidePitch, glideBlend);
    glideView.rotation.z = -glider.bank * 0.10 * glideBlend;
    return glideView;
  }
  if (cliffBlend < 0.001) return camera;
  cliffView.copy(camera, false);
  tempCameraPos.copy(player.position).add(cliffOffset);
  cliffView.position.lerp(tempCameraPos, cliffBlend);
  const { x, z } = cliffView.position;
  cliffView.position.y = Math.max(cliffView.position.y, sampleGroundHeight(x, z) + 1.5);
  camera.getWorldDirection(tempCameraDir);
  tempCameraLook.copy(camera.position).addScaledVector(tempCameraDir, 9);
  tempCameraPos.copy(player.position);
  tempCameraPos.y += 1.6;
  cliffView.lookAt(tempCameraLook.lerp(tempCameraPos, cliffBlend));
  return cliffView;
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

  const camGroundY = sampleGroundHeight(camera.position.x, camera.position.z);
  camera.position.y = Math.max(camera.position.y, camGroundY + 3.5);

  if (state.wormShake > 0.001) {
    const shakeScale = isRecover ? 0.12 : 0.18;
    camera.position.x += Math.sin(state.elapsed * 57) * state.wormShake * shakeScale;
    camera.position.y += Math.sin((state.elapsed * 79) + 0.6) * state.wormShake * (shakeScale * 0.58);
    camera.position.z += Math.cos((state.elapsed * 63) + 1.4) * state.wormShake * shakeScale;
  }

  camera.lookAt(tempCameraLook);
}

function updateRockPitch(delta, forward) {
  if (delta >= 1 || flight.piloting) {
    cameraPitchAssist = cameraDrop = cameraFall = 0;
    cameraLookY = null;
  }
  if (flight.piloting) return;
  const gripping = climbing.state.mode === "hands" || climbing.state.mode === "mantle";
  const velocity = player.userData.velocity;
  let lift = 0;
  if (glider.active || glider.wormLeap) {
    cameraDrop = 0;
  } else if (gripping || wormRide.active || climbing.state.mode === "belt" || player.userData.grounded) {
    cameraDrop = 0;
    if (!wormRide.active && (gripping || player.userData.grounded) && state.surfaceType === "rock") {
      // Peek over the lip before the feet leave it. Keep that framing in
      // flight so the start of a fall doesn't tilt the view back up.
      tempCameraProbe.copy(player.position);
      tempCameraProbe.y += 2;
      if (raycastWorldCollision(tempCameraProbe, forward, 4)) {
        if (gripping) lift = THREE.MathUtils.lerp(0.29, -0.35, THREE.MathUtils.smoothstep(-velocity.y, 0, 6));
      } else {
        tempCameraProbe.addScaledVector(forward, 4);
        const floor = sampleGroundHeight(tempCameraProbe.x, tempCameraProbe.z);
        const hit = raycastWorldCollision(tempCameraProbe, tempDown, 8);
        const drop = player.position.y - Math.max(floor, hit?.point.y ?? -Infinity);
        cameraDrop = THREE.MathUtils.smoothstep(drop, 1.5, 5);
      }
    }
  }

  // Apply only the change in assistance to the mouse/touch aim. A manual
  // look up or down still orbits the player and never accumulates drift.
  const pitch = THREE.MathUtils.clamp(camera.rotation.x - cameraPitchAssist, -1.55, 1.55);
  // Looking out from a handhold puts the wall directly behind the camera.
  // Stay above the climber, even if a catch just stopped a vertical fall.
  const facingOut = forward.x * climbing.state.wallX + forward.z * climbing.state.wallZ;
  const overWall = gripping ? THREE.MathUtils.smoothstep(facingOut, -0.25, 0.4) : 0;
  const fall = THREE.MathUtils.smoothstep(-velocity.y, 1, 18);
  const weight = 1 - THREE.MathUtils.smoothstep(pitch, -0.12, 0.5);
  const tiltDown = Math.max(0, pitch + 1.38) * Math.max(0.8 * overWall, (0.42 + fall * 0.32) * cameraDrop);
  const assist = (lift - tiltDown) * weight;
  cameraPitchAssist = THREE.MathUtils.damp(cameraPitchAssist, assist, 7, delta);
  camera.rotation.x = THREE.MathUtils.clamp(pitch + cameraPitchAssist, -1.55, 1.55);
  const speed = Math.hypot(velocity.x, velocity.z);
  const vertical = 1 - THREE.MathUtils.smoothstep(speed, 0, CONFIG.playerSpeed);
  const overhead = weight * Math.max(0.93 * overWall, fall * cameraDrop * (0.38 + 0.5 * vertical));
  cameraFall = THREE.MathUtils.damp(cameraFall, overhead, 10, delta);
}

function clearCameraBoom(origin, boom) {
  // The pivot stays inside the torso. Check both it and the clearance
  // above/below it, including very near hits as the player rounds a crest.
  const length = boom.length();
  tempCameraDir.copy(boom).divideScalar(length);
  let clear = length;
  for (let offset = -0.65; offset <= 0.65; offset += 0.65) {
    tempCameraProbe.copy(origin);
    tempCameraProbe.y += offset;
    const hit = raycastWorldCollision(tempCameraProbe, tempCameraDir, clear);
    if (hit) clear = Math.max(0, hit.distance - 0.35);
  }
  return clear / length;
}

export function updateCameraRig(delta) {
  const handhold = player.userData.cliff === "grip" && climbing.state.mode === "hands";
  if (handhold) {
    const { wallX, wallZ } = climbing.state;
    // Stay outside the rock and look across the climber's shoulder.
    tempCameraDir.set(5 * wallX - 9 * wallZ, 8, 5 * wallZ + 9 * wallX);
    cliffOffset.lerp(tempCameraDir, cliffBlend < 0.001 ? 1 : 1 - Math.exp(-7 * delta));
  }
  cliffBlend = THREE.MathUtils.damp(cliffBlend, handhold ? 1 : 0, 10, delta);

  if (state.wormPhase === "devour" || state.wormPhase === "recover") {
    if (!flight.piloting) player.visible = true;
    cameraPitchAssist = cameraDrop = cameraFall = 0;
    updateDevourCamera(delta);
    return;
  }

  camera.getWorldDirection(tempForward);
  tempForward.y = 0;
  if (tempForward.lengthSq() < 0.0001) tempForward.set(0, 0, -1);
  tempForward.normalize();
  updateRockPitch(delta, tempForward);

  // Orbit above the wing with room to see into the valley. Keep the
  // pointer-lock pitch untouched, including when the player lands.
  glideBlend = THREE.MathUtils.damp(glideBlend, glider.active ? 1 : 0, 5, delta);
  glidePitch = THREE.MathUtils.clamp(camera.rotation.x - 0.085 - glider.pitch * 0.22, -1.15, 0.2);
  const sideView = Math.abs(Math.sin(camera.rotation.y - glider.yaw));
  const radius = Math.max(25 + 6 * sideView + 3 * Math.abs(glider.bank), 23 / camera.aspect);
  const crouchAmount = player.userData.crouchAmount;
  // Pull back and up while riding so the whole worm is in view.
  wormRide.cam = THREE.MathUtils.damp(wormRide.cam, wormRide.active ? 1 : 0, 2.5, delta);
  const cameraHeight = THREE.MathUtils.lerp(CONFIG.cameraHeight, CONFIG.crouchCameraHeight, crouchAmount) + (wormRide.cam * 18) + (flight.cam * 4);
  const cameraDistance = THREE.MathUtils.lerp(CONFIG.cameraDistance, CONFIG.crouchCameraDistance, crouchAmount) + (wormRide.cam * 60) + (flight.cam * 30);
  // Orbit around the body when looking up or down. Vertical smoothing
  // affects the far end only, never the origin of the visibility check.
  const feetY = player.position.y;
  cameraLookY = THREE.MathUtils.damp(cameraLookY ?? feetY, feetY, 16, delta);
  cameraLookY = THREE.MathUtils.clamp(cameraLookY, feetY - 0.5, feetY + 0.5);
  tempCameraLook.copy(player.position);
  const pivotHeight = 2.9 * player.scale.y + wormRide.cam * 18 + flight.cam * 4;
  tempCameraLook.y += THREE.MathUtils.lerp(pivotHeight, 6.5, glideBlend);
  const rise = cameraHeight - pivotHeight;
  const neutral = Math.atan2(rise, cameraDistance);
  // As a drop becomes a near-vertical fall, swing the boom overhead so
  // the tip passes underneath it instead of forcing a sudden zoom.
  const footOrbit = THREE.MathUtils.lerp(THREE.MathUtils.clamp(
    Math.max(neutral, -camera.rotation.x) - Math.max(0, camera.rotation.x), -1.1, 1.45
  ), neutral, wormRide.cam);
  // In a craft the camera swings with the view, so the craft always sits below the crosshair
  // and never hides what its guns are pointing at.
  const flightOrbit = THREE.MathUtils.clamp(0.24 - camera.rotation.x, -0.3, 1.35);
  const orbit = THREE.MathUtils.lerp(THREE.MathUtils.lerp(footOrbit, flightOrbit, flight.cam), 0.11 - glidePitch, glideBlend);
  const distance = THREE.MathUtils.lerp(Math.hypot(cameraDistance, rise), radius, glideBlend);
  tempCameraBoom.copy(tempForward).multiplyScalar(-distance * Math.cos(orbit) * (1 - cameraFall));
  tempCameraBoom.y = distance * Math.sin(orbit) + (cameraLookY - feetY);
  // Keep the forward sightline clear of the cloak, including on touch screens.
  const shoulderTarget = 1.8 * (1 - wormRide.cam) * (1 - flight.cam) * (1 - glideBlend) * (1 - cameraFall);
  cameraShoulderAmount = THREE.MathUtils.lerp(cameraShoulderAmount, shoulderTarget, 1 - Math.exp(-7 * delta));
  if (Math.abs(cameraShoulderAmount) > 0.001) {
    tempRight.crossVectors(tempForward, tempUp).normalize();
    tempCameraBoom.addScaledVector(tempRight, cameraShoulderAmount);
  }
  // Only the boom length is smoothed: it shortens at once when something blocks the
  // view and eases back out afterwards.
  let clearFraction = clearCameraBoom(tempCameraLook, tempCameraBoom);
  // A dune or the worm's back in the way also shortens the boom. Lifting the camera over
  // it would leave the view pointing at the sky with the player off the bottom edge.
  for (let step = 0; step < 13 && clearFraction > 0; step += 1) {
    tempCameraPos.copy(tempCameraLook).addScaledVector(tempCameraBoom, clearFraction);
    const floor = Math.max(
      sampleGroundHeight(tempCameraPos.x, tempCameraPos.z) + 1.5,
      wormBody.topAt(tempCameraPos.x, tempCameraPos.z) + 3
    );
    if (tempCameraPos.y >= floor) break;
    clearFraction = Math.max(0, clearFraction - 0.08);
  }
  cameraBoom = clearFraction < cameraBoom
    ? clearFraction
    : THREE.MathUtils.damp(cameraBoom, clearFraction, CONFIG.cameraFollowSharpness, delta);
  camera.position.copy(tempCameraLook).addScaledVector(tempCameraBoom, cameraBoom);
  // With the rock immediately behind us, keep the cloak out of the lens.
  const viewDistance = camera.position.distanceTo(tempCameraLook);
  if (!flight.piloting) player.visible = cliffBlend > 0.25 || glider.active || viewDistance > (player.visible ? 1.65 : 2.05);

  const camGroundY = sampleGroundHeight(camera.position.x, camera.position.z);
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
