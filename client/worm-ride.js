// Mounting, steering and leaving the worm.
import * as THREE from "three";
import { CONFIG, IS_MOBILE } from "./config.js";
import { terrain, ROCK_PATCHES, camera, mobileInput, player, rideReins, wormBody } from "./main.js";
import { sendMoveUpdate } from "./multiplayer.js";
import { tempForward, tempRight } from "./scratch.js";
import { cancelHarvest } from "./spice.js";
import { glider, keyState, mp, remotePlayers, state, worm, wormRide } from "./state.js";
import { getSurfaceType, sampleGroundHeight } from "./terrain.js";
import {
  getDisplayedWormPhase, getDisplayedWormState, setWormTargetHotspot, startWormRetreat,
} from "./worm.js";

// Worm riding. Online the server owns the ride; offline the page runs the same rules.
const WORM_MOUNT_RANGE = CONFIG.wormMountRange;
const WORM_MOUNT_BODY_RANGE = CONFIG.wormMountBodyRange;
const WORM_RIDE_SECONDS = CONFIG.wormRideDuration;
const tempRidePoint = new THREE.Vector3();

export function updateRidePose(delta) {
  const remoteRider = !wormRide.active && mp.connected && wormRide.riderId ? remotePlayers.get(wormRide.riderId) : null;
  const figure = wormRide.active ? player : (remoteRider ? remoteRider.mesh : null);
  const reins = rideReins;
  if (reins.figure && reins.figure !== figure && reins.figure !== player && reins.figure.userData.legs) {
    // A remote rider who got off: stand them straight again.
    reins.figure.userData.legs[0].rotation.x = 0;
    reins.figure.userData.legs[1].rotation.x = 0;
  }
  if (reins.figure && reins.figure !== figure) reins.figure.userData.ridePose = 0;
  reins.figure = figure;
  reins.pose = THREE.MathUtils.damp(reins.pose, figure ? 1 : 0, 7, delta);
  const show = !!figure && !!figure.userData.legs && wormBody.group.visible;
  for (let i = 0; i < 2; i += 1) {
    reins.ropes[i].visible = show;
    reins.hooks[i].visible = show;
  }
  if (!show) return;

  const data = figure.userData;
  const amount = figure === player ? reins.pose : 1;
  const sway = Math.sin(state.elapsed * 2.3) * 0.06;
  const base = figure === player ? data.legs[0].rotation.x : 0;
  data.legs[0].rotation.x = base + ((0.46 + sway) * amount);
  data.legs[1].rotation.x = -base - ((0.38 - sway) * amount);
  data.ridePose = amount; // arms.js puts the left hand on the reins

  figure.updateWorldMatrix(true, true);
  data.armState.arms.left.hand.getWorldPosition(reins.hand);
  const { x: hx, z: hz } = wormBody.riderDirection(tempForward, wormRide.seat);
  for (let i = 0; i < 2; i += 1) {
    const side = i === 0 ? -1 : 1;
    const ax = figure.position.x + (hx * 7.5) + (-hz * side * 2.6);
    const az = figure.position.z + (hz * 7.5) + (hx * side * 2.6);
    reins.anchor.set(ax, figure.position.y - 1.9, az);
    reins.span.subVectors(reins.anchor, reins.hand);
    const length = reins.span.length();
    const rope = reins.ropes[i];
    rope.position.copy(reins.hand).addScaledVector(reins.span, 0.5);
    rope.quaternion.setFromUnitVectors(reins.up, reins.span.multiplyScalar(1 / Math.max(0.001, length)));
    rope.scale.set(1, length, 1);
    const hook = reins.hooks[i];
    hook.position.copy(reins.anchor);
    hook.quaternion.copy(rope.quaternion);
  }
}

// Dust and the travelling worm body. Rendering only: reads worm and player state.
function wormRideYaw() {
  camera.getWorldDirection(tempForward);
  return Math.atan2(-tempForward.x, -tempForward.z);
}

// W speeds the worm up, S slows it, Shift spurs it. A touch stick does the first two.
function rideThrottle() {
  const stick = IS_MOBILE && mobileInput.active ? mobileInput.moveY : 0;
  if (keyState.Shift || keyState.ShiftLeft || keyState.ShiftRight) return 2;
  if (keyState.KeyW || stick > 0.5) return 1;
  if (keyState.KeyS || stick < -0.5) return -1;
  return 0;
}

function updateRideButtons(riding) {
  if (!IS_MOBILE) return;
  document.querySelector(".mc-jump").textContent = riding ? "Leap" : "Jump";
  if (glider.enabled && !mp.connected) document.querySelector(".mc-interact").textContent = riding ? "Glide" : "E";
}

// seat: how far behind the head the rider stands (the server's choice online).
export function startLocalRide(seconds, seat) {
  wormRide.active = true;
  wormRide.seat = Number.isFinite(seat) ? seat : wormBody.seatAt(player.position.x, player.position.z);
  wormRide.left = Number.isFinite(seconds) ? seconds : WORM_RIDE_SECONDS;
  wormRide.mountBuffer = 0;
  wormRide.leapQueued = false;
  wormRide.seated = 0;
  player.userData.jumpBuffer = 0;
  updateRideButtons(true);
  wormRide.steerTimer = 0;
  cancelHarvest(false);
}

// The rider comes down from where they stand on the worm's back: no setting down beside it.
// A leap throws them clear with the worm's own speed; otherwise the worm sinks away under them.
const LEAP_UP = 14, LEAP_SIDE = 18;

export function stopLocalRide(reason, wormVx = worm.velocity.x, wormVz = worm.velocity.z) {
  if (!wormRide.active) return;
  wormRide.active = false;
  wormRide.leapQueued = false;
  updateRideButtons(false);
  const data = player.userData;
  if (reason === "jump") {
    const direction = wormBody.riderDirection(tempForward, wormRide.seat);
    // Off to the side the rider is looking toward, so they choose which flank to land on.
    camera.getWorldDirection(tempRight);
    const side = (tempRight.x * -direction.z + tempRight.z * direction.x) >= 0 ? 1 : -1;
    data.velocity.set(
      (Number(wormVx) || 0) * 0.5 - direction.z * LEAP_SIDE * side,
      LEAP_UP,
      (Number(wormVz) || 0) * 0.5 + direction.x * LEAP_SIDE * side,
    );
  } else if (reason !== "glide") {
    data.velocity.set(0, 0, 0);
  }
  if (reason !== "glide") {
    data.grounded = false;
    data.jumpBuffer = data.coyoteTimer = 0;
    // Coming off a worm is not a fall: the landing costs nothing.
    data.wormDrop = true;
  }
  wormRide.note = reason === "rock" ? "The worm will not cross rock"
    : reason === "spent" ? "The worm tires and dives"
    : reason === "jump" ? "You leap clear" : "";
  wormRide.noteTimer = wormRide.note ? 3 : 0;
}

function endOfflineRide(reason) {
  const vx = worm.velocity.x, vz = worm.velocity.z;
  setWormTargetHotspot(null);
  if (reason === "jump") {
    // The worm keeps going and dives once it is well clear.
    startWormRetreat();
    worm.retreatTime = CONFIG.wormRetreatSlowSeconds ?? 10;
  } else {
    worm.state = "off_map";
    worm.velocity.set(0, 0, 0);
  }
  state.wormCooldown = Math.max(state.wormCooldown, 8);
  stopLocalRide(reason, vx, vz);
}

export function releaseForGlide() {
  if (mp.connected || !wormRide.active || worm.state !== "ridden") return false;
  const speed = Math.hypot(worm.velocity.x, worm.velocity.z);
  const { x, z } = wormBody.riderDirection(tempForward, wormRide.seat);
  endOfflineRide("glide");
  // A rolling plate can be just under the sand when the rider pushes off.
  const pos = player.position;
  pos.y = Math.max(pos.y, sampleGroundHeight(pos.x, pos.z));
  player.userData.velocity.set(x * speed, 0, z * speed);
  return true;
}

// Returns true while the player is being carried, so normal movement is skipped.
export function updateWormRide(delta) {
  wormRide.noteTimer = Math.max(0, wormRide.noteTimer - delta);
  if (!wormRide.active) {
    const wormState = getDisplayedWormState();
    const onPlatform = GameWorld.isOnBasePlatform(player.position.x, player.position.z);
    if (onPlatform) wormRide.mountBuffer = 0;
    const travelling = !onPlatform && getDisplayedWormPhase() === "idle"
      && (wormState === "inbound" || wormState === "hunting" || wormState === "retreat");
    const wormDistance = Math.hypot(player.position.x - worm.position.x, player.position.z - worm.position.z);
    wormRide.chase = travelling && wormState === "retreat" && wormDistance <= 160 && !(mp.connected && wormRide.riderId)
      ? Math.round(wormDistance - WORM_MOUNT_RANGE) : 0;
    wormRide.canMount = travelling && state.playerHealth > 0 && !(mp.connected && wormRide.riderId)
      && (wormDistance <= WORM_MOUNT_RANGE
        || wormBody.distanceTo(player.position.x, player.position.z) <= WORM_MOUNT_BODY_RANGE);
    wormRide.retryIn = Math.max(0, wormRide.retryIn - delta);
    if (wormRide.canMount && wormRide.mountBuffer > 0 && !state.paused && !wormRide.retryIn) {
      if (mp.connected) {
        sendMoveUpdate();
        mp.sendTimer = 0;
        wormRide.retryIn = 0.12;
        mp.emit("wormMount");
      } else {
        worm.state = "ridden";
        worm.rideTime = 0;
        setWormTargetHotspot(null);
        startLocalRide(WORM_RIDE_SECONDS);
      }
    }
    wormRide.mountBuffer = Math.max(0, wormRide.mountBuffer - delta);
    if (!wormRide.active) return false;
  }

  wormRide.canMount = false;
  wormRide.chase = 0;
  wormRide.left = Math.max(0, wormRide.left - delta);
  const yaw = wormRideYaw();
  // A tap may finish between frames. Keep it through the server's seating delay.
  wormRide.seated += delta;
  const wantsOff = wormRide.leapQueued && (!mp.connected || wormRide.seated >= 0.7);
  if (wantsOff) wormRide.leapQueued = false;
  if (mp.connected) {
    wormRide.steerTimer -= delta;
    if (wormRide.steerTimer <= 0) {
      wormRide.steerTimer = 0.08;
      mp.emit("wormSteer", { yaw, throttle: rideThrottle() });
    }
    if (wantsOff) mp.emit("wormDismount");
  } else {
    worm.rideTime += delta;
    const beforeX = worm.position.x;
    const beforeZ = worm.position.z;
    GameWorld.stepWormRide(worm, yaw, rideThrottle(), delta, CONFIG);
    const edge = (CONFIG.worldSize * 0.5) - 10;
    worm.position.x = THREE.MathUtils.clamp(worm.position.x, -edge, edge);
    worm.position.z = THREE.MathUtils.clamp(worm.position.z, -edge, edge);
    worm.position.y = sampleGroundHeight(worm.position.x, worm.position.z);
    if (getSurfaceType(worm.position.x, worm.position.z) === "rock") {
      worm.position.x = beforeX;
      worm.position.z = beforeZ;
      endOfflineRide("rock");
      return false;
    }
    if (wantsOff || worm.rideTime >= WORM_RIDE_SECONDS) {
      endOfflineRide(wantsOff ? "jump" : "spent");
      return false;
    }
  }

  // Stand on the crown of the worm where the rider climbed on, facing the way it travels.
  wormBody.riderPoint(tempRidePoint, wormRide.seat);
  if (wormBody.group.visible) player.position.copy(tempRidePoint);
  player.userData.velocity.set(0, 0, 0);
  player.userData.grounded = true;
  const direction = wormBody.riderDirection(tempForward, wormRide.seat);
  player.rotation.y = Math.atan2(direction.x, direction.z);
  state.surfaceType = "rock";
  return true;
}

export function ridingTowardRock() {
  const dx = worm.velocity.x, dz = worm.velocity.z;
  const speedSq = dx * dx + dz * dz;
  if (speedSq < 1) return false;
  for (let t = 0.25; t <= 1.5; t += 0.25) {
    if (GameWorld.isBedrock(terrain, worm.position.x + dx * t, worm.position.z + dz * t)) return true;
  }
  // Closest approach along the next 1.5 seconds of the current heading.
  return ROCK_PATCHES.some(p => {
    const x = p.x - worm.position.x, z = p.z - worm.position.z;
    const t = THREE.MathUtils.clamp((x * dx + z * dz) / speedSq, 0, 1.5);
    return (x - dx * t) ** 2 + (z - dz * t) ** 2 <= p.radius ** 2;
  });
}
