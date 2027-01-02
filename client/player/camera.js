// Third-person camera and its obstruction checks.
import { seaHeight } from "./swimming.js";
import * as THREE from "three";
import { distanceToScenery, raptorObstruction, raycastWorldCollision } from "../world/collision.js";
import { CONFIG } from "../config.js";
import { chaseView } from "../vehicles/flight-camera.js";
import { wormTopAt } from "../worms/worm-fleet.js";
import { tempForward, tempRight, tempUp } from "../scratch.js";
import { glider, state, worm, wormRide } from "../state.js";
import { sampleGroundHeight, smoothstep } from "../world/arrakis/terrain.js";

let baseFov, camera, climbing, craftFX, flight, harvester, player;
export function configureCameraRig(dependencies) {
  ({ baseFov, camera, climbing, craftFX, flight, harvester, player } = dependencies);
}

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

let glideBlend = 0;
let glidePitch = 0;
const effectView = new THREE.PerspectiveCamera();
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

export function renderCamera() {
  // Apply recoil to the rendered view only. Mouse aim and the next shot stay stable.
  const beamShake = state.lasgunFiring && !reducedMotion.matches;
  if (glideBlend <= 0.001 && !craftFX.shaking && !beamShake) return camera;
  effectView.copy(camera, false);
  effectView.rotation.x = THREE.MathUtils.lerp(camera.rotation.x, glidePitch, glideBlend);
  effectView.rotation.z = -glider.bank * 0.10 * glideBlend;
  if (beamShake) {
    effectView.position.x += Math.cos(state.elapsed * 71) * 0.012;
    effectView.position.y += Math.sin(state.elapsed * 87) * 0.015;
  }
  craftFX.shakeView(effectView);
  return effectView;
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
  // Follow the slide into the mouth before pulling out to reveal the worm.
  const body = player.userData.deathBody;
  if (body && !body.gone) {
    tempCameraLook.copy(player.position).y += 1;
    tempCameraPos.set(state.wormTarget.x + Math.cos(orbitAngle) * 15,
      Math.max(player.position.y + 17, state.wormTarget.y + 44), state.wormTarget.z + Math.sin(orbitAngle) * 15);
  }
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

function updateRockPitch(delta, forward) {
  if (delta >= 1 || flight.piloting) {
    cameraPitchAssist = cameraDrop = cameraFall = 0;
    cameraLookY = null;
  }
  if (flight.piloting) return;
  // A wall or hull contact can last just one frame. Keep the current aim
  // through the grab and discard crest assist so it cannot unwind on release.
  if (player.userData.cliff || player.userData.raptorContact) {
    cameraPitchAssist = cameraDrop = cameraFall = 0;
    return;
  }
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

  // Orbiting on a ledge must not turn the drop ahead into mouse input.
  // Keep the current view when stopping, including any tilt already applied.
  if (!gripping && player.userData.grounded && !wormRide.active && !glider.active &&
      Math.hypot(velocity.x, velocity.z) < .5) {
    cameraPitchAssist = 0;
    cameraFall = THREE.MathUtils.damp(cameraFall, 0, 10, delta);
    return;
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

function boomBelowGround(fraction) {
  tempCameraPos.copy(tempCameraLook).addScaledVector(tempCameraBoom, fraction);
  const { x, y, z } = tempCameraPos;
  return y < sampleGroundHeight(x, z, y) + 1.5 || y < wormTopAt(x, z) + 3;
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
    const hull = flight.piloting ? Infinity : raptorObstruction(harvester.hullsWith(flight.solids), tempCameraProbe, tempCameraDir, clear);
    const nearest = Math.min(hit?.distance ?? Infinity, hull);
    if (nearest <= clear) clear = Math.max(0, nearest - 0.35);
  }
  // A ray grazing the lip of an arch can suddenly lose several metres.
  // Ease in as the side of the boom approaches the rock. Keep the ray as
  // the hard limit, so even a quick mouse turn never clips through a wall.
  if (!flight.piloting && !wormRide.active && !glider.active && !player.userData.sailing) {
    const radius = .75, slope = 5.2, margin = .62;
    for (let d = 1.8; d < clear + margin && clear > 2.1; d += .55) {
      tempCameraProbe.copy(origin).addScaledVector(tempCameraDir, d);
      const gap = distanceToScenery(tempCameraProbe, radius + (clear + margin - d) / slope);
      // Only an actual obstruction should force a switch to first person.
      clear = Math.min(clear, Math.max(2.1, d - margin + Math.max(0, gap - radius) * slope));
    }
  }
  return clear / length;
}

// A pilot killed with their aircraft leaves nothing standing in the air where it was.
function pilotLost() {
  return state.lostWithCraft && (state.holtzmanDeathTimer > 0 || state.pvpDead || state.playerHealth <= 0);
}

export function updateCameraRig(delta) {
  if (state.wormPhase === "devour" || state.wormPhase === "recover") {
    if (!flight.piloting) player.visible = !player.userData.deathBody?.gone && !pilotLost();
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
  const cameraHeight = (player.userData.sailing ? 6 : 0) + THREE.MathUtils.lerp(CONFIG.cameraHeight, CONFIG.crouchCameraHeight, crouchAmount) + (wormRide.cam * 18) + (flight.cam * chaseView.lift);
  const cameraDistance = (player.userData.sailing ? 21 : 0) + CONFIG.cameraDistance + (wormRide.cam * 60) + (flight.cam * (flight.isLighter ? 42 : chaseView.distance));
  // Orbit around the body when looking up or down. Vertical smoothing
  // affects the far end only, never the origin of the visibility check.
  const feetY = player.position.y;
  cameraLookY = THREE.MathUtils.damp(cameraLookY ?? feetY, feetY, 16, delta);
  cameraLookY = THREE.MathUtils.clamp(cameraLookY, feetY - 0.5, feetY + 0.5);
  tempCameraLook.copy(player.position);
  const pivotHeight = chaseView.pivot + (CONFIG.crouchCameraHeight - CONFIG.cameraHeight) * crouchAmount + wormRide.cam * 18 + flight.cam * chaseView.lift;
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
  // In space, where the ship points wherever the pilot looks, it follows straight behind.
  const flightOrbit = chaseView.orbit(camera.rotation.x, flight.space);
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
  // Check the whole boom, from the pilot out. A thin ridge can block
  // the view even when the far end is clear. Allow a fully compressed
  // boom when looking away from a vertical face instead of lifting the
  // camera onto the ledge above or rotating it around the player.
  const steps = Math.min(16, Math.ceil(tempCameraBoom.length() * clearFraction));
  for (let step = 1; step <= steps; step++) {
    const fraction = clearFraction * step / steps;
    if (boomBelowGround(fraction)) {
      // Find the actual contact instead of jumping back a whole sampling step.
      let low = clearFraction * (step - 1) / steps, high = fraction;
      for (let i = 0; i < 5; i++) {
        const mid = (low + high) / 2;
        if (boomBelowGround(mid)) high = mid;
        else low = mid;
      }
      clearFraction = low;
      break;
    }
  }
  cameraBoom = clearFraction < cameraBoom
    ? clearFraction
    : THREE.MathUtils.damp(cameraBoom, clearFraction, CONFIG.cameraFollowSharpness, delta);
  camera.position.copy(tempCameraLook).addScaledVector(tempCameraBoom, cameraBoom);
  // With the rock immediately behind us, keep the cloak out of the lens.
  const viewDistance = camera.position.distanceTo(tempCameraLook);
  if (!flight.piloting) player.visible = !player.userData.sailing && !player.userData.deathBody?.gone && !pilotLost() &&
    (glider.active || viewDistance > (player.visible ? 1.65 : 2.05));

  const camGroundY = sampleGroundHeight(camera.position.x, camera.position.z, camera.position.y);
  camera.position.y = Math.max(camera.position.y, camGroundY + 1.5);
  // Never let the view dip inside the travelling worm.
  camera.position.y = Math.max(camera.position.y, wormTopAt(camera.position.x, camera.position.z) + 3);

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

  // The water mesh moves with the waves. Fog and reflections switch at zero.
  const waveY = seaHeight(camera.position.x, camera.position.z);
  if (Number.isFinite(waveY)) camera.position.y = Math.max(camera.position.y, Math.max(0, waveY) + .65);

  // Widen the chase view as the thopter accelerates beyond cruise.
  const targetFov = flight.pilot?.armed ? chaseView.fov(flight.speed) : baseFov;
  if (state.lasgunFovPunchTimer > 0 && !reducedMotion.matches) {
    const progress = state.lasgunFovPunchTimer / CONFIG.lasgunFovPunchDuration;
    const bump = Math.pow(progress, 1.5) * CONFIG.lasgunFovPunchAmount;
    camera.fov = targetFov + bump;
    camera.updateProjectionMatrix();
  } else if (camera.fov !== targetFov) {
    camera.fov = targetFov;
    camera.updateProjectionMatrix();
  }
}
