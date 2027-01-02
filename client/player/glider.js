// Solo cloth wing. The character controller still owns impacts and landing.
import { MathUtils, Vector3 } from "three";
import { raycastWorldCollision } from "../world/collision.js";
import { CONFIG, IS_MOBILE } from "../config.js";
import { glider, keyState, mp, state, wormRide } from "../state.js";
import { sampleGroundHeight, samplePlayerGroundHeight } from "../world/arrakis/terrain.js";
import { MAX_RIDGE_LIFT, sampleRidgeLift } from "../world/arrakis/ridge-lift.js";
import { releaseForGlide } from "../worms/worm-ride.js";

let camera, climbing, controls, flight, mobileInput, player, sandMaterial, terrain;
export function configureGlider(dependencies) {
  ({ camera, climbing, controls, flight, mobileInput, player, sandMaterial, terrain } = dependencies);
}

const takeoffDirection = new Vector3();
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
  if (player.userData.sailing || player.userData.swimming || player.userData.shore || !glider.enabled || glider.active || flight.piloting ||
      state.playerHealth <= 0 || state.pvpDead || state.holtzmanDeathTimer > 0 ||
      state.wormPhase === "devour" || state.wormPhase === "recover") return false;
  // Leaping from a worm into a glide is still solo only: online, the server ends the ride.
  if (wormRide.active) return !mp.connected;
  if (glider.wormLeap) return true;
  if (climbing.state.mode !== "none") return false;
  const { x, y, z } = player.position;
  const dx = -Math.sin(camera.rotation.y), dz = -Math.cos(camera.rotation.y);
  // The contact solver latches on the next movement step. Give a jump
  // into a face within reach that step before taking the hands away.
  if (tapped && raycastWorldCollision(player.position, takeoffDirection.set(dx, 0, dz),
    CONFIG.playerCollisionRadius + 0.6)) return false;
  if (!player.userData.grounded && clearance() > (tapped ? 1 : 6)) return true;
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
  if (IS_MOBILE) {
    document.body.classList.add("gliding");
    document.querySelector(".mc-jump").textContent = "Opening";
  }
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
  if (IS_MOBILE) {
    document.body.classList.remove("gliding");
    document.querySelector(".mc-jump").textContent = "Jump";
  }
  // Reuse the cliff leap's brief air-drag exemption for a voluntary fold.
  if (manual) climbing.state.glide = 0.9;
  else {
    keyState.KeyS = false;
    if (mobileInput.moveY < 0) mobileInput.moveY = 0;
  }
  glider.active = false;
  glider.spread = 0;
  glider.touchDive = false;
  glider.ridgeLift = 0;
}

const LEVEL_VIEW = -0.28; // the view the game starts with: level flight

export function flyGlider(dt) {
  if (dt <= 0) return;
  const v = player.userData.velocity;
  const stick = IS_MOBILE && mobileInput.active;
  const turn = clamp(Number(keyState.KeyD) - Number(keyState.KeyA) + (stick ? mobileInput.moveX : 0), -1, 1);
  const forward = clamp(Number(keyState.KeyW) - Number(keyState.KeyS) + (stick ? mobileInput.moveY : 0), -1, 1);
  glider.age += dt;
  if (glider.spread < 1) {
    glider.spread = smoothstep(glider.age, 0, 0.38);
    if (IS_MOBILE && glider.spread === 1) document.querySelector(".mc-jump").textContent = "Fold";
  }
  glider.height = clearance();
  // Holding forward follows the view up and down as well as round: look down to dive,
  // look up to flare. Letting go still leaves the view free to look around.
  const look = forward > 0 ? camera.rotation.x - LEVEL_VIEW : 0;
  const lookDive = clamp((-look - 0.1) / 0.5, 0, 1) * forward;
  const lookFlare = clamp((look - 0.1) / 0.5, 0, 1) * forward;
  glider.brake = damp(glider.brake, Math.max(0, -forward, lookFlare), 5, dt);
  glider.dive = damp(glider.dive, Math.max(lookDive, (keyState.KeyC || glider.touchDive) && forward >= 0 ? 1 : 0), 4, dt);
  const { brake, dive } = glider;

  // Wind rising off a windward cliff carries the wing up. It changes height, never heading.
  const { uWind, uGust } = sandMaterial.userData.uniforms;
  const wind = uWind.value, gust = uGust.value;
  const risingAir = sampleRidgeLift(terrain, player.position, wind, gust);

  // Let go to coast and look around. Forward steers towards the view
  // without tipping the nose down. A manual bank carries the view with it.
  const offset = camera.rotation.y - glider.yaw;
  const follow = forward > 0 && Math.abs(turn) < 0.05;
  const aim = clamp(-2 * Math.atan2(Math.sin(offset), Math.cos(offset)), -1, 1);
  glider.bank = damp(glider.bank, MAX_BANK * (follow ? aim * forward : turn), 5.5, dt);
  const yawStep = -1.6 * glider.bank * (1 - 0.28 * dive) * dt;
  glider.yaw += yawStep;
  if (!follow) camera.rotation.y += yawStep;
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
  const swell = 0.55 * gust * Math.sin(glider.age * 1.7) * (1 - glider.ridgeLift / MAX_RIDGE_LIFT);
  // Close to the ground, flaring cushions the descent without bouncing
  // back up. Keeping the brakes on still brings the pilot down.
  const flare = brake * (1 - smoothstep(glider.height, 1, 10));
  const sink = 2.9 + 10 * dive + 0.5 * brake + bankLoss - swell - 2 * flare;
  const targetY = pullUp * (1 - flare) + glider.ridgeLift - sink;
  const gravity = CONFIG.playerGravity * (v.y < 0 ? CONFIG.playerFallGravityMultiplier : 1);
  // Keep the launch arc and limit opening force in a late freefall.
  const lift = clamp((targetY - v.y) * 4.4, -gravity, 100);
  v.y += MathUtils.lerp(-gravity, lift, glider.spread) * dt;
  glider.pitch = damp(glider.pitch, clamp(-v.y / glider.speed, -0.4, 0.55) - 0.14 * brake, 5, dt);

  const drift = gust * 2.5 * glider.spread;
  v.x = -Math.sin(glider.yaw) * glider.speed + wind.x * drift;
  v.z = -Math.cos(glider.yaw) * glider.speed + wind.y * drift;
}
