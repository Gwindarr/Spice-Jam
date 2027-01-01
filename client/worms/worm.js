// The worm's behaviour: hunting, warning, devouring, and following the server's worm online.
import * as THREE from "three";
import { CONFIG } from "../config.js";
import { startDeath } from "../player/death.js";
import { breachStyle, camera, flight, player, rng, sfx, wormHazard } from "../main.js";
import { sampleStrongestNoiseHotspot } from "./noise.js";
import { respawnAtBase } from "../player/spawn.js";
import { cancelHarvest, setSpiceCargoVisual } from "../missions/spice.js";
import { mp, state, worm, wormRide } from "../state.js";
import { killTargetsInRadius } from "../targets.js";
import { getSurfaceType, isInsideWorldBounds, sampleGroundHeight, smoothstep } from "../world/arrakis/terrain.js";
import { applyNetworkWorm, wormRecord } from "./worm-fleet.js";

const trail = [];
let leavingWorm = false;
export const wormNetTarget = { x: 0, z: 0, glide: false };

export function wormProximity(target = state.wormTarget) {
  const d = Math.hypot(player.position.x - target.x, player.position.z - target.z);
  return 1 - smoothstep((d - CONFIG.wormWarningRadius) / 160);
}

export function getWormThreatFactor(radius = CONFIG.wormWarningRadius, target = state.wormTarget) {
  if (state.surfaceType !== "sand") return 0;
  const dx = player.position.x - target.x;
  const dz = player.position.z - target.z;
  const distance = Math.hypot(dx, dz);
  return THREE.MathUtils.clamp(1 - (distance / Math.max(1, radius)), 0, 1);
}

export function isLocalWormDeathPhase() {
  return state.wormPhase === "devour" || state.wormPhase === "recover";
}

export function getDisplayedWormPhase() {
  if (!mp.connected) return state.wormPhase;
  return isLocalWormDeathPhase() ? state.wormPhase : state.wormNetPhase;
}

export function getDisplayedWormTimer() {
  if (!mp.connected) return state.wormTimer;
  return isLocalWormDeathPhase() ? state.wormTimer : state.wormNetTimer;
}

export function getDisplayedWormState() {
  if (!mp.connected) return worm.state;
  return state.wormNetState;
}

// Call every frame. `silent` is for a frozen offline world, or being on another planet.
export function updateWormHiss(silent = false) {
  const wormState = getDisplayedWormState();
  const phase = getDisplayedWormPhase();
  let strength = 0;
  if (!silent && phase === "warning") strength = 0.7; // circling just below the marker
  else if (!silent && phase === "idle") {
    if (wormRide.active) strength = 0.45; // softer, since a ride lasts up to 50 seconds
    else if (["inbound", "hunting", "retreat", "ridden"].includes(wormState)) strength = 1;
  }
  const source = phase === "warning" ? state.wormTarget : worm.position;
  const right = camera.matrixWorld.elements; // the first column is the camera's right-hand side
  sfx.wormHiss.update({
    strength,
    dx: source.x - player.position.x,
    dz: source.z - player.position.z,
    rightX: right[0],
    rightZ: right[2],
  });
}

export function broadcastWormRadio(message) {
  state.wormRadioMessage = message;
  state.wormRadioTimer = CONFIG.wormRadioMessageDuration;
}

function spawnWorm(hotspot) {
  const { x, z } = WormPursuit.spawnPoint(hotspot, rng);
  worm.position.set(x, sampleGroundHeight(x, z), z);
  worm.velocity.set(0, 0, 0);
  trail.length = 0;
  leavingWorm = false;
  worm.state = "inbound";
  worm.lastSpawnTime = state.elapsed;
  WormPursuit.setTarget(worm, hotspot);
}

export function startWormRetreat() {
  leavingWorm = worm.state === "ridden";
  const goal = WormPursuit.retreatGoal(worm.position, player.position, null, rng);
  WormPursuit.beginRetreat(worm, goal);
}

function beginWormWarning() {
  const breachSpeed = Math.hypot(worm.velocity.x, worm.velocity.z);
  const breachAngle = Math.random() * Math.PI * 2;
  breachStyle.kind = GameWorld.wormAttackStyle(Math.hypot(worm.targetVelocity.x, worm.targetVelocity.z), Math.random(), Math.random(), CONFIG);
  breachStyle.dirX = breachSpeed > 0.5 ? worm.velocity.x / breachSpeed : Math.cos(breachAngle);
  breachStyle.dirZ = breachSpeed > 0.5 ? worm.velocity.z / breachSpeed : Math.sin(breachAngle);
  state.wormTarget.copy(worm.position);
  worm.velocity.set(0, 0, 0);
  state.wormPhase = "warning";
  state.wormTimer = CONFIG.wormWarningDuration;
  sfx.wormWarning.play({ volumeMultiplier: wormProximity() });
  state.signLevel = Math.max(
    state.signLevel,
    CONFIG.wormWarningSignFloor * getWormThreatFactor(CONFIG.wormPullRadius)
  );
  worm.noisePressure *= 0.72;
}

export function anchorWormAtStrikeTarget() {
  trail.length = 0;
  worm.position.copy(state.wormTarget);
  worm.position.y = sampleGroundHeight(worm.position.x, worm.position.z);
  worm.velocity.set(0, 0, 0);
}

export function updateWormUiTimers(delta) {
  if (state.wormCrushed) {
    state.pvpDeathTimer = Math.max(0, state.pvpDeathTimer - delta);
    if (!mp.connected && !state.pvpDeathTimer) {
      state.wormRecoveryTimer = CONFIG.wormDevourMessageDuration;
      respawnAtBase({ applyMaulaLoadout: true, wormDeathSite: state.wormDevourStart });
    }
  }
  if (state.wormRecoveryTimer > 0) {
    state.wormRecoveryTimer = Math.max(0, state.wormRecoveryTimer - delta);
  }
  if (state.spawnProtectionTimer > 0) {
    state.spawnProtectionTimer = Math.max(0, state.spawnProtectionTimer - delta);
  }
  if (state.wormRadioTimer > 0) {
    state.wormRadioTimer = Math.max(0, state.wormRadioTimer - delta);
  }
}

export function canWormTakePlayer() {
  return state.surfaceType === "sand" && state.playerHealth > 0 && !state.pvpDead
    && state.holtzmanDeathTimer <= 0 && !isLocalWormDeathPhase() && state.spawnProtectionTimer <= 0;
}

export function startWormCrush(aboard = flight.piloting) {
  state.wormCrushed = state.pvpDead = true;
  state.pvpDeathTimer = CONFIG.wormRespawnDelayDuration;
  state.playerHealth = state.spiceCarry = state.playerPoisonTimer = 0;
  state.shieldActive = false;
  state.wormDevourStart.copy(player.position);
  cancelHarvest();
  setSpiceCargoVisual(player, false);
  if (aboard) {
    state.lostWithCraft = true;
    flight.swallowed();
  } else {
    startDeath(player, "crush");
  }
  player.userData.velocity.set(0, 0, 0);
}

function checkRunover(x, z) {
  if (x === worm.position.x && z === worm.position.z) return false;
  GameWorld.recordWormTrail(trail, worm.position, CONFIG);
  if (!leavingWorm && !canWormTakePlayer()) return false;
  const head = GameWorld.wormHeadContact(x, z, worm.position, player.position, 1, CONFIG);
  if (!head && !GameWorld.wormBodyContact(worm.position, trail, player.position, 1, CONFIG)) {
    leavingWorm = false;
    return false;
  }
  if (leavingWorm) return false;
  if (head && worm.state !== "retreat") {
    state.wormTarget.copy(worm.position);
    beginDevour();
    return true;
  }
  startWormCrush();
  return false;
}

export function updateWormActor(delta) {
  if (state.wormCooldown > 0) {
    state.wormCooldown = Math.max(0, state.wormCooldown - delta);
  }
  if (worm.state === "ridden") {
    GameWorld.recordWormTrail(trail, worm.position, CONFIG);
    return; // steered by its rider in updateWormRide
  }

  const hotspot = sampleStrongestNoiseHotspot();
  worm.noisePressure = WormAttraction.nextPressure(worm.noisePressure, hotspot?.strength ?? 0, delta);

  if (state.wormPhase === "warning") {
    WormPursuit.aimStrike(worm, hotspot, state.wormTarget, breachStyle.kind, state.wormTimer, delta, getSurfaceType);
    state.wormTarget.y = sampleGroundHeight(state.wormTarget.x, state.wormTarget.z);
  }
  if (state.wormPhase !== "idle") {
    worm.velocity.set(0, 0, 0);
    return;
  }

  if (worm.state === "off_map") {
    WormPursuit.setTarget(worm, null);
    worm.velocity.set(0, 0, 0);
    if (WormPursuit.canSpawn(worm, hotspot, state.wormCooldown, state.elapsed)) spawnWorm(hotspot);
    return;
  }

  const { x: fromX, z: fromZ } = worm.position;
  if (worm.state === "inbound" || worm.state === "hunting") {
    const inbound = worm.state === "inbound";
    const next = WormPursuit.pursue(worm, hotspot, state.wormCooldown, delta);
    if (next === "retreat") return startWormRetreat();
    worm.position.y = sampleGroundHeight(worm.position.x, worm.position.z);
    if (checkRunover(fromX, fromZ)) return;
    if (inbound && !isInsideWorldBounds(fromX, fromZ) && isInsideWorldBounds(worm.position.x, worm.position.z)) {
      broadcastWormRadio("Radio: worm sign. Contact inbound.");
    }
    if (next === "hunting") {
      worm.state = "hunting";
      broadcastWormRadio("Radio: worm sign. It's under the dunes.");
    }
    if (next === "warning") beginWormWarning();
    return;
  }

  if (worm.state === "retreat") {
    if (!worm.targetHotspot) {
      startWormRetreat();
    }

    WormPursuit.retreat(worm, delta);
    const { x, z } = worm.position;
    worm.position.y = sampleGroundHeight(x, z);
    checkRunover(fromX, fromZ);
    const distance = Math.hypot(x - player.position.x, z - player.position.z);
    if (WormPursuit.shouldDive(worm, distance, isInsideWorldBounds(x, z, -40))) {
      worm.state = "off_map";
      worm.velocity.set(0, 0, 0);
      WormPursuit.setTarget(worm, null);
    }
  }
}

export function beginDevour() {
  state.playerHealth = 0;
  state.wormDevourStart.copy(player.position);
  player.userData.velocity.set(0, 0, 0);
  player.userData.grounded = false;
  player.userData.jumpBuffer = 0;
  state.spiceCarry = 0;
  setSpiceCargoVisual(player, false);
  cancelHarvest();
  state.shieldActive = false;
  state.noiseLevel = 0;
  state.signLevel = 0;
  state.noiseImpulse = 0;
  state.wormPhase = "devour";
  if (!flight.piloting && !state.lostWithCraft) startDeath(player, "worm", { from: state.wormTarget });
  state.wormTimer = CONFIG.wormDevourDuration;
  sfx.wormDevour.play({ volumeMultiplier: 1 });
}

export function beginRecoverFromDevour() {
  anchorWormAtStrikeTarget();
  player.position.set(state.wormTarget.x, state.wormTarget.y - 28, state.wormTarget.z);
  player.userData.velocity.set(0, 0, 0);
  player.userData.grounded = false;
  state.wormPhase = "recover";
  state.wormTimer = CONFIG.wormRespawnDelayDuration;
}

export function finishDevour() {
  anchorWormAtStrikeTarget();
  state.wormRecoveryTimer = CONFIG.wormDevourMessageDuration;
  state.wormPhase = "idle";
  state.wormCooldown = CONFIG.wormCooldownDuration;
  state.wormShake = 0;
  wormHazard.group.visible = false;
  if (!mp.connected) {
    startWormRetreat();
    respawnAtBase({ applyMaulaLoadout: true, wormDeathSite: state.wormDevourStart });
  }
}

export function startNetworkWormDevour(data) {
  if (!data?.target) return;
  state.playerHealth = 0;
  state.wormDevourId = data.wormId ?? 0;
  wormRecord(state.wormDevourId).target.set(data.target.x ?? state.wormTarget.x, 0, data.target.z ?? state.wormTarget.z);
  state.wormTarget.set(
    data.target.x ?? state.wormTarget.x,
    state.wormTarget.y,
    data.target.z ?? state.wormTarget.z
  );
  state.wormTarget.y = sampleGroundHeight(state.wormTarget.x, state.wormTarget.z);
  state.wormDevourStart.copy(player.position);
  player.userData.velocity.set(0, 0, 0);
  player.userData.grounded = false;
  player.userData.jumpBuffer = 0;
  state.spiceCarry = 0;
  setSpiceCargoVisual(player, false);
  cancelHarvest();
  state.noiseLevel = 0;
  state.signLevel = 0;
  state.noiseImpulse = 0;
  state.shieldActive = false;
  state.playerPoisonTimer = 0;
  state.pvpDead = false;
  state.pvpDeathTimer = 0;
  state.wormPhase = "devour";
  if (!flight.piloting && !state.lostWithCraft) startDeath(player, "worm", { from: state.wormTarget });
  state.wormTimer = typeof data.devourDuration === "number"
    ? data.devourDuration
    : CONFIG.wormDevourDuration;
  state.wormShake = Math.max(state.wormShake, CONFIG.wormShakeBreach * 0.9);
  sfx.wormDevour.play({ volumeMultiplier: 1 });
}

// Online, each worm's state lives in worm-fleet.js; this is the one-worm message every server sends.
export function applyNetworkWormState(data) {
  applyNetworkWorm(data);
}

export function applyNetworkWormStrike(data) {
  if (!data) return;
  const strikeId = Number(data.id);
  if (Number.isFinite(strikeId)) {
    // Each worm counts its own strikes.
    const wormId = data.wormId ?? 0;
    if (strikeId <= (mp.lastWormStrikeIds[wormId] ?? 0)) return;
    mp.lastWormStrikeIds[wormId] = strikeId;
  }
  const x = Number(data.x);
  const z = Number(data.z);
  const radius = Number(data.radius);
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(radius)) return;
  killTargetsInRadius({ x, z }, Math.max(0, radius), data.deathKind === "worm" ? "worm" : "crumple");
}
