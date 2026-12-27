// The cloth wing is solo equipment. It supplies velocity to the ordinary
// character controller so rock, cliff and landing rules stay the same.
import { MathUtils } from "three";
import { CONFIG, IS_MOBILE } from "./config.js";
import { camera, climbing, controls, flight, mobileInput, player, sandMaterial } from "./main.js";
import { glider, keyState, mp, state, wormRide } from "./state.js";
import { sampleGroundHeight, samplePlayerGroundHeight } from "./terrain.js";
import { releaseForGlide } from "./worm-ride.js";

function clearance() {
  const { x, y, z } = player.position;
  return Math.max(0, y - samplePlayerGroundHeight(x, z) - CONFIG.playerStandHeight);
}

// An ordinary jump on flat ground peaks below 5 m. On foot, require either
// clear air under the boots or a real drop just beyond the lip.
export function canGlide() {
  if (!glider.enabled || glider.active || mp.connected || flight.piloting ||
      state.playerHealth <= 0 || state.pvpDead ||
      state.holtzmanDeathTimer > 0 || state.wormPhase === "devour" || state.wormPhase === "recover") return false;
  if (wormRide.active) return true;
  if (climbing.state.mode !== "none") return false;
  if (!player.userData.grounded && clearance() > 6) return true;
  const { x, y, z } = player.position;
  const yaw = camera.rotation.y;
  const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
  // Cheap terrain test first. Check spire support only at likely launch points.
  if (sampleGroundHeight(x + 8 * dx, z + 8 * dz) >= y - 13) return false;
  return samplePlayerGroundHeight(x + 8 * dx, z + 8 * dz) < y - 13 &&
    samplePlayerGroundHeight(x + 3 * dx, z + 3 * dz) < y + 1;
}

export function openGlider() {
  if (state.paused || !controls.isLocked || !canGlide()) return false;
  const data = player.userData;
  const fromWorm = wormRide.active;
  if (fromWorm && !releaseForGlide()) return false;
  glider.active = true;
  if (IS_MOBILE) document.body.classList.add("gliding");
  glider.age = glider.spread = glider.bank = glider.pitch = 0;
  const speed = Math.hypot(data.velocity.x, data.velocity.z);
  glider.yaw = camera.rotation.y;
  glider.speed = Math.max(17, speed);
  glider.height = clearance();
  // A standing launch pushes off with the normal jump. Unfurling in
  // freefall never resets the descent speed or grants a second jump.
  if (fromWorm) {
    // Redirect part of the worm's momentum upward as the wing catches
    // air. A faster ride earns more height, even over flat sand.
    const rise = speed * 0.68;
    data.velocity.y = Math.hypot(CONFIG.playerJumpVelocity, rise);
    glider.speed = Math.max(17, Math.sqrt(speed * speed - rise * rise));
    if (speed > 1) glider.yaw = Math.atan2(-data.velocity.x, -data.velocity.z);
    climbing.state.mode = "none";
  } else if (data.grounded) {
    data.velocity.y = CONFIG.playerJumpVelocity;
  }
  data.grounded = false;
  data.jumpBuffer = data.coyoteTimer = 0;
  data.cliff = null;
  climbing.state.glide = 0;
  wormRide.mountBuffer = 0;
  state.shieldActive = false;
  state.knifeTimer = 0;
  return true;
}

export function foldGlider() {
  if (!glider.active) return;
  if (IS_MOBILE) document.body.classList.remove("gliding");
  // Finish a flare without immediately walking backwards on touchdown.
  keyState.KeyS = false;
  if (mobileInput.moveY < 0) mobileInput.moveY = 0;
  glider.active = false;
  glider.spread = 0;
}

export function flyGlider(dt) {
  const { clamp, damp, smoothstep } = MathUtils;
  const v = player.userData.velocity;
  const stick = IS_MOBILE && mobileInput.active;
  const turn = clamp(Number(keyState.KeyD) - Number(keyState.KeyA) + (stick ? mobileInput.moveX : 0), -1, 1);
  const push = clamp(Number(keyState.KeyW) - Number(keyState.KeyS) + (stick ? mobileInput.moveY : 0), -1, 1);
  glider.age += dt;
  glider.spread = smoothstep(glider.age, 0.04, 0.55);
  glider.height = clearance();
  glider.bank = damp(glider.bank, turn * 0.68, 5.5, dt);
  glider.pitch = damp(glider.pitch, push, 4, dt);
  const dive = Math.max(0, glider.pitch);
  const brake = Math.max(0, -glider.pitch);
  const load = Math.abs(glider.bank) / 0.68;

  // Bank turns the wing and carries the current look offset with it.
  // Mouse / touch look never changes the actual direction of flight.
  const yawStep = -1.48 * glider.bank * (1 - 0.25 * dive) * dt;
  glider.yaw += yawStep;
  camera.rotation.y += yawStep;
  if (IS_MOBILE) mobileInput.lookYaw = camera.rotation.y;
  player.rotation.y = glider.yaw + Math.PI;

  // Best range at trim. Diving trades height for speed. Pulling back
  // spends that speed on a flare, then the wing settles into a slow sink.
  const trim = 34 + 19 * dive - 18 * brake;
  glider.speed = damp(glider.speed, trim, 1.1 + 0.5 * brake, dt);
  const flare = brake * clamp((glider.speed - 16) / 9, 0, 1);
  const sink = 10.5 + 15 * dive + 3 * load * load - 2 * brake - 6 * flare;
  const gravity = CONFIG.playerGravity * (v.y < 0 ? CONFIG.playerFallGravityMultiplier : 1);
  // Limit opening force. A wing deployed metres before impact may be too late.
  const lift = clamp((-sink - v.y) * 5, -gravity, 95);
  v.y += MathUtils.lerp(-gravity, lift, glider.spread) * dt;

  const { uWind, uGust } = sandMaterial.userData.uniforms;
  const drift = uGust.value * 2.5 * glider.spread;
  v.x = -Math.sin(glider.yaw) * glider.speed + uWind.value.x * drift;
  v.z = -Math.cos(glider.yaw) * glider.speed + uWind.value.y * drift;
}
