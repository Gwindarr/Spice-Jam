// Solo cloth wing. The character controller still owns impacts and landing.
import { MathUtils } from "three";
import { CONFIG, IS_MOBILE } from "./config.js";
import { camera, climbing, controls, flight, mobileInput, player, sandMaterial, terrain } from "./main.js";
import { glider, keyState, mp, state, wormRide } from "./state.js";
import { sampleGroundHeight, samplePlayerGroundHeight } from "./terrain.js";
import { MAX_RIDGE_LIFT, ridgeBank, sampleRidgeLift } from "./ridge-lift.js";
import { releaseForGlide } from "./worm-ride.js";

const CRUISE = 35;
const MAX_BANK = 0.62;
const { clamp, damp, smoothstep } = MathUtils;

function clearance() {
  const { x, y, z } = player.position;
  return Math.max(0, y - samplePlayerGroundHeight(x, z) - CONFIG.playerStandHeight);
}

// A second tap is deliberate even on a small jump. Hold-to-open needs a
// real drop so holding Jump on level ground doesn't keep opening the wing.
export function canGlide(tapped = false) {
  if (!glider.enabled || glider.active || mp.connected || flight.piloting ||
      state.playerHealth <= 0 || state.pvpDead || state.holtzmanDeathTimer > 0 ||
      state.wormPhase === "devour" || state.wormPhase === "recover") return false;
  if (wormRide.active || glider.wormLeap) return true;
  if (climbing.state.mode !== "none") return false;
  if (!player.userData.grounded && clearance() > (tapped ? 1 : 6)) return true;
  const { x, y, z } = player.position;
  const dx = -Math.sin(camera.rotation.y), dz = -Math.cos(camera.rotation.y);
  if (sampleGroundHeight(x + 8 * dx, z + 8 * dz) >= y - 13) return false;
  return samplePlayerGroundHeight(x + 8 * dx, z + 8 * dz) < y - 13 &&
    samplePlayerGroundHeight(x + 3 * dx, z + 3 * dz) < y + 1;
}

// Jump immediately and leave a real airborne window for the second press.
// The first jump alone stays low enough for an ordinary dismount.
export function jumpFromWorm() {
  if (!canGlide() || !releaseForGlide()) return false;
  const data = player.userData;
  glider.wormLeap = true;
  data.grounded = false;
  data.jumpBuffer = data.coyoteTimer = 0;
  data.velocity.y = 12;
  data.cliff = null;
  climbing.state.mode = "none";
  return true;
}

export function openGlider(tapped = false) {
  if (state.paused || !controls.isLocked || !canGlide(tapped)) return false;
  if (wormRide.active && !jumpFromWorm()) return false;
  const data = player.userData;
  const v = data.velocity;
  glider.active = true;
  if (IS_MOBILE) document.body.classList.add("gliding");
  glider.age = glider.spread = glider.bank = glider.pitch = glider.brake = glider.dive = 0;
  const speed = Math.hypot(v.x, v.z);
  glider.yaw = speed > 5 ? Math.atan2(-v.x, -v.z) : camera.rotation.y;
  glider.speed = Math.max(22, speed);
  glider.height = clearance();
  // The worm's forward speed can be converted into lift only once.
  if (glider.wormLeap) {
    const rise = speed * 0.68;
    v.y += rise;
    glider.speed = Math.max(22, Math.sqrt(speed * speed - rise * rise));
    glider.wormLeap = false;
  } else if (data.grounded) {
    v.y = CONFIG.playerJumpVelocity;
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

export function foldGlider(manual = false) {
  glider.wormLeap = false;
  if (!glider.active) return;
  if (IS_MOBILE) document.body.classList.remove("gliding");
  // Reuse the cliff leap's brief air-drag exemption for a voluntary fold.
  if (manual) climbing.state.glide = 0.9;
  else {
    keyState.KeyS = false;
    if (mobileInput.moveY < 0) mobileInput.moveY = 0;
  }
  glider.active = false;
  glider.spread = 0;
  glider.touchDive = false;
  glider.ridgeLift = glider.ridgeTurn = 0;
}

export function flyGlider(dt) {
  if (dt <= 0) return;
  const v = player.userData.velocity;
  const stick = IS_MOBILE && mobileInput.active;
  const turn = clamp(Number(keyState.KeyD) - Number(keyState.KeyA) + (stick ? mobileInput.moveX : 0), -1, 1);
  const forward = clamp(Number(keyState.KeyW) - Number(keyState.KeyS) + (stick ? mobileInput.moveY : 0), -1, 1);
  glider.age += dt;
  if (glider.spread < 1) glider.spread = smoothstep(glider.age, 0, 0.38);
  glider.height = clearance();
  glider.brake = damp(glider.brake, Math.max(0, -forward), 5, dt);
  glider.dive = damp(glider.dive, (keyState.KeyC || glider.touchDive) && forward >= 0 ? 1 : 0, 4, dt);
  const { brake, dive } = glider;

  const { uWind, uGust } = sandMaterial.userData.uniforms;
  const wind = uWind.value, gust = uGust.value;
  const risingAir = sampleRidgeLift(terrain, player.position, wind, gust);

  // Let the wing bank along a windward face only when the pilot is
  // coasting. A manual bank, aiming with forward, diving or braking wins.
  const offset = camera.rotation.y - glider.yaw;
  const aim = clamp(-2 * Math.atan2(Math.sin(offset), Math.cos(offset)), -1, 1);
  const follow = forward > 0 && Math.abs(turn) < 0.05;
  const coast = Math.abs(turn) < 0.05 && (!follow || Math.abs(aim) < 0.08)
    && forward >= 0 && !keyState.KeyC && !glider.touchDive;
  glider.ridgeTurn = coast && glider.spread === 1 && glider.height > 40 && risingAir > 0
    ? ridgeBank(terrain, player.position, wind, glider.yaw, glider.bank, glider.speed) : 0;
  const steer = glider.ridgeTurn || (follow ? aim * forward : turn);
  glider.bank = damp(glider.bank, MAX_BANK * steer, 5.5, dt);
  const yawStep = -1.6 * glider.bank * (1 - 0.28 * dive) * dt;
  glider.yaw += yawStep;
  if (!follow || glider.ridgeTurn) camera.rotation.y += yawStep;
  if (IS_MOBILE) mobileInput.lookYaw = camera.rotation.y;
  player.rotation.y = glider.yaw + Math.PI;

  // At trim, three metres of height buy about 35 m of travel. Spend
  // altitude to accelerate, and recover some kinetic energy on a pull-up.
  const oldSpeed = glider.speed;
  glider.speed = damp(oldSpeed, CRUISE + 24 * dive - 17 * brake, 0.82 + 0.48 * brake, dt);
  const energy = (oldSpeed ** 2 - glider.speed ** 2) / (2 * CONFIG.playerGravity * dt);
  const pullUp = energy > 0 ? energy * (0.35 + 0.63 * brake) : energy;
  const bankLoss = 1.25 * (glider.bank / MAX_BANK) ** 2;
  // Ease in over a few metres and let a dive or flare take priority.
  const support = risingAir * glider.spread * (1 - dive) * (1 - brake);
  glider.ridgeLift = damp(glider.ridgeLift, support, 4, dt);
  // In steady flight even the strongest gust leaves 0.4 m/s of sink.
  const swell = 0.55 * gust * Math.sin(glider.age * 1.7) * (1 - glider.ridgeLift / MAX_RIDGE_LIFT);
  // Close to the ground, flaring cushions the descent without bouncing
  // back up. Keeping the brakes on still brings the pilot down.
  const flare = brake * (1 - smoothstep(glider.height, 1, 10));
  const sink = 2.9 + 10 * dive + 0.5 * brake + bankLoss - swell - 2 * flare;
  const targetY = pullUp * (1 - flare) - Math.max(0.4, sink - glider.ridgeLift);
  const gravity = CONFIG.playerGravity * (v.y < 0 ? CONFIG.playerFallGravityMultiplier : 1);
  // Keep the launch arc and limit opening force in a late freefall.
  const lift = clamp((targetY - v.y) * 4.4, -gravity, 100);
  v.y += MathUtils.lerp(-gravity, lift, glider.spread) * dt;
  glider.pitch = damp(glider.pitch, clamp(-v.y / glider.speed, -0.4, 0.55) - 0.14 * brake, 5, dt);

  const drift = gust * 2.5 * glider.spread;
  v.x = -Math.sin(glider.yaw) * glider.speed + wind.x * drift;
  v.z = -Math.cos(glider.yaw) * glider.speed + wind.y * drift;
}
