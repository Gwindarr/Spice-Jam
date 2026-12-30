// The worm's behaviour: hunting, warning, devouring, and following the server's worm online.
import * as THREE from "three";
import { CONFIG, randomRange } from "./config.js";
import { breachStyle, camera, player, rng, sfx, wormHazard } from "./main.js";
import { emitNoiseImpulse, sampleStrongestNoiseHotspot } from "./noise.js";
import { tempClusterCenter, tempWormTarget } from "./scratch.js";
import { isShieldOperational } from "./shield.js";
import { respawnAtBase } from "./spawn.js";
import { cancelHarvest, setSpiceCargoVisual } from "./spice.js";
import { mp, state, worm, wormRide } from "./state.js";
import { killTargetsInRadius } from "./targets.js";
import { getSurfaceType, isInsideWorldBounds, sampleGroundHeight, smoothstep } from "./terrain.js";
import { startLocalRide, stopLocalRide } from "./worm-ride.js";

const tempWormPull = new THREE.Vector3();
const tempWormDesired = new THREE.Vector3();
// How the worm comes up this time: "rise" (straight up), "lunge" (bursts out at an
// angle along its path and arcs over) or "gulp" (a wide mouth that barely clears the sand).
const BREACH_STYLES = ["rise", "lunge", "gulp"];
export const wormNetTarget = { x: 0, z: 0, glide: false };

export function getPlayerClusterCenter(out = tempClusterCenter) {
  const actors = getWormTrackedActors();
  if (actors.length === 0) {
    out.set(
      player.position.x,
      sampleGroundHeight(player.position.x, player.position.z),
      player.position.z
    );
    return out;
  }

  out.set(0, 0, 0);
  for (const actor of actors) {
    out.x += actor.position.x;
    out.z += actor.position.z;
  }
  out.multiplyScalar(1 / actors.length);
  out.y = sampleGroundHeight(out.x, out.z);
  return out;
}

export function getWormTrackedActors() {
  return [{
    position: player.position,
    velocity: player.userData.velocity,
    surfaceType: state.surfaceType,
    noiseLevel: state.noiseLevel,
    signLevel: state.signLevel,
    shieldActive: isShieldOperational(),
    spiceCarry: state.spiceCarry,
    harvestActive: Boolean(state.harvestNode),
  }];
}

export function wormProximity(target = state.wormTarget) {
  const d = Math.hypot(player.position.x - target.x, player.position.z - target.z);
  return 1 - smoothstep((d - CONFIG.wormWarningRadius) / 160);
}

export function getWormThreatFactor(radius = CONFIG.wormWarningRadius) {
  if (state.surfaceType !== "sand") return 0;
  const dx = player.position.x - state.wormTarget.x;
  const dz = player.position.z - state.wormTarget.z;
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

export function setWormTargetHotspot(target) {
  if (!target) {
    worm.targetHotspot = null;
    worm.targetVelocity.x = worm.targetVelocity.z = 0;
    return;
  }

  if (!worm.targetHotspot) {
    worm.targetHotspot = new THREE.Vector3();
  }

  worm.targetHotspot.copy(target);
  worm.targetHotspot.y = sampleGroundHeight(worm.targetHotspot.x, worm.targetHotspot.z);
}

function trackWormTargetHotspot(target, delta) {
  if (!target) return;

  if (!worm.targetHotspot) {
    worm.targetHotspot = new THREE.Vector3();
    worm.targetHotspot.copy(target);
  } else {
    const fromX = worm.targetHotspot.x, fromZ = worm.targetHotspot.z;
    worm.targetHotspot.x = THREE.MathUtils.damp(
      worm.targetHotspot.x,
      target.x,
      CONFIG.wormHotspotTrackSharpness,
      delta
    );
    worm.targetHotspot.z = THREE.MathUtils.damp(
      worm.targetHotspot.z,
      target.z,
      CONFIG.wormHotspotTrackSharpness,
      delta
    );
    // How fast the target is moving, for choosing and aiming a lunge.
    if (delta > 0) {
      const v = worm.targetVelocity;
      v.x = THREE.MathUtils.damp(v.x, (worm.targetHotspot.x - fromX) / delta, 6, delta);
      v.z = THREE.MathUtils.damp(v.z, (worm.targetHotspot.z - fromZ) / delta, 6, delta);
    }
  }

  worm.targetHotspot.y = sampleGroundHeight(worm.targetHotspot.x, worm.targetHotspot.z);
}

export function broadcastWormRadio(message) {
  state.wormRadioMessage = message;
  state.wormRadioTimer = CONFIG.wormRadioMessageDuration;
}

    export function pickWormTargetForActor(actor) {
  const velocity = actor.velocity ?? tempWormPull.set(0, 0, 0);
  const speed = Math.hypot(velocity.x, velocity.z);
  let dirX = 0;
  let dirZ = 0;

  if (speed > 0.5) {
    dirX = velocity.x / speed;
    dirZ = velocity.z / speed;
  }

  const leadDistance = THREE.MathUtils.lerp(
    0,
    CONFIG.wormLeadDistance,
    THREE.MathUtils.clamp(speed / (CONFIG.playerSpeed * CONFIG.playerRunMultiplier), 0, 1)
  );

  const halfWorld = (CONFIG.worldSize * 0.5) - 10;
  let x = THREE.MathUtils.clamp(actor.position.x + (dirX * leadDistance), -halfWorld, halfWorld);
  let z = THREE.MathUtils.clamp(actor.position.z + (dirZ * leadDistance), -halfWorld, halfWorld);

  if (getSurfaceType(x, z) !== "sand") {
    x = actor.position.x;
    z = actor.position.z;
  }

  tempWormTarget.set(x, sampleGroundHeight(x, z), z);
  return tempWormTarget;
}

function spawnWormOutsideCluster(target) {
  const clusterCenter = getPlayerClusterCenter(tempClusterCenter);

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const angle = randomRange(0, Math.PI * 2, rng);
    const distance = randomRange(CONFIG.wormSpawnMinDistance, CONFIG.wormSpawnMaxDistance, rng);
    const x = clusterCenter.x + (Math.cos(angle) * distance);
    const z = clusterCenter.z + (Math.sin(angle) * distance);
    worm.position.set(x, sampleGroundHeight(x, z), z);
    worm.velocity.set(0, 0, 0);
    worm.state = "inbound";
    worm.lastSpawnTime = state.elapsed;
    setWormTargetHotspot(target);
    return;
  }
}

export function steerWormTowards(target, speed, steering, delta) {
  if (!target) return Infinity;

  tempWormDesired.set(
    target.x - worm.position.x,
    0,
    target.z - worm.position.z
  );
  const distance = tempWormDesired.length();

  if (distance > 0.001) {
    tempWormDesired.divideScalar(distance).multiplyScalar(speed);
    worm.velocity.lerp(tempWormDesired, 1 - Math.exp(-steering * delta));
  } else {
    worm.velocity.multiplyScalar(Math.exp(-steering * delta));
  }

  worm.position.addScaledVector(worm.velocity, delta);
  worm.position.y = sampleGroundHeight(worm.position.x, worm.position.z);
  return distance;
}

export function startWormRetreat() {
  const clusterCenter = getPlayerClusterCenter(tempClusterCenter);
  tempWormDesired.set(
    worm.position.x - clusterCenter.x,
    0,
    worm.position.z - clusterCenter.z
  );

  if (tempWormDesired.lengthSq() < 0.001) {
    const angle = randomRange(0, Math.PI * 2, rng);
    tempWormDesired.set(Math.cos(angle), 0, Math.sin(angle));
  }

  tempWormDesired.normalize().multiplyScalar(CONFIG.wormOffMapTravelDistance);
  tempWormTarget.set(
    worm.position.x + tempWormDesired.x,
    0,
    worm.position.z + tempWormDesired.z
  );
  tempWormTarget.y = sampleGroundHeight(tempWormTarget.x, tempWormTarget.z);

  setWormTargetHotspot(tempWormTarget);
  worm.state = "retreat";
  worm.retreatTime = 0;
  worm.noisePressure = Math.min(worm.noisePressure, 0.32);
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
    CONFIG.wormWarningSignFloor * getWormThreatFactor(CONFIG.wormWarningRadius)
  );
  worm.noisePressure *= 0.72;
}

export function anchorWormAtStrikeTarget() {
  worm.position.copy(state.wormTarget);
  worm.position.y = sampleGroundHeight(worm.position.x, worm.position.z);
  worm.velocity.set(0, 0, 0);
}

export function updateTrackedWormTarget(delta, progress) {
  if (!worm.targetHotspot) return;
  if (breachStyle.kind === "lunge") {
    // A lunge keeps aiming ahead of a runner until just before it comes up.
    if (progress >= CONFIG.wormChaseLockProgress) return;
    const aim = GameWorld.wormLeadPoint(worm.targetHotspot, worm.targetVelocity,
      state.wormTimer + CONFIG.wormStrikeDelay + CONFIG.wormChaseLeadExtra, CONFIG.wormChaseLeadMax);
    if (getSurfaceType(aim.x, aim.z) !== "sand") return;
    state.wormTarget.x = THREE.MathUtils.damp(state.wormTarget.x, aim.x, CONFIG.wormChaseTrack, delta);
    state.wormTarget.z = THREE.MathUtils.damp(state.wormTarget.z, aim.z, CONFIG.wormChaseTrack, delta);
    return;
  }
  if (progress >= CONFIG.wormTargetLockProgress) return;
  if (getSurfaceType(worm.targetHotspot.x, worm.targetHotspot.z) !== "sand") return;

  const trackStrength = CONFIG.wormTargetTrackStrength
    * (1 - (progress / CONFIG.wormTargetLockProgress));
  state.wormTarget.x = THREE.MathUtils.damp(state.wormTarget.x, worm.targetHotspot.x, trackStrength, delta);
  state.wormTarget.z = THREE.MathUtils.damp(state.wormTarget.z, worm.targetHotspot.z, trackStrength, delta);
}

export function applyWormPull(delta, strength) {
  if (state.surfaceType !== "sand" || strength <= 0) return;

  tempWormPull.set(
    state.wormTarget.x - player.position.x,
    0,
    state.wormTarget.z - player.position.z
  );
  const distance = tempWormPull.length();
  if (distance < 0.001 || distance >= CONFIG.wormPullRadius) return;

  const pullFalloff = 1 - (distance / CONFIG.wormPullRadius);
  const pullStrength = strength * pullFalloff * pullFalloff;
  tempWormPull.divideScalar(distance);
  player.userData.velocity.x += tempWormPull.x * pullStrength * delta;
  player.userData.velocity.z += tempWormPull.z * pullStrength * delta;
  player.position.x += tempWormPull.x * pullStrength * delta * 0.18;
  player.position.z += tempWormPull.z * pullStrength * delta * 0.18;
}

export function updateWormUiTimers(delta) {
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

export function updateWormActor(delta) {
  if (state.wormCooldown > 0) {
    state.wormCooldown = Math.max(0, state.wormCooldown - delta);
  }
  if (worm.state === "ridden") return; // steered by its rider in updateWormRide

  const hotspot = sampleStrongestNoiseHotspot();
  const hotspotStrength = hotspot ? hotspot.strength : 0;
  const pressureResponse = hotspotStrength > worm.noisePressure
    ? CONFIG.wormNoisePressureRise
    : CONFIG.wormNoisePressureDecay;
  worm.noisePressure = THREE.MathUtils.damp(
    worm.noisePressure,
    hotspotStrength,
    pressureResponse,
    delta
  );

  if (state.wormPhase === "warning" && hotspot) {
    trackWormTargetHotspot(hotspot.position, delta);
  }

  if (state.wormPhase !== "idle") {
    worm.velocity.set(0, 0, 0);
    return;
  }

  if (
    worm.state === "off_map" &&
    state.wormCooldown <= 0 &&
    hotspot &&
    (state.elapsed - worm.lastSpawnTime) >= CONFIG.wormCooldownDuration &&
    worm.noisePressure >= CONFIG.wormNoisePressureSpawnThreshold
  ) {
    spawnWormOutsideCluster(hotspot.position);
  }

  if (worm.state === "off_map") {
    setWormTargetHotspot(null);
    worm.velocity.set(0, 0, 0);
    return;
  }

  if (worm.state === "inbound") {
    if (hotspot) {
      trackWormTargetHotspot(hotspot.position, delta);
    }
    if (!worm.targetHotspot) {
      startWormRetreat();
      return;
    }

    const wasInside = isInsideWorldBounds(worm.position.x, worm.position.z);
    const distance = steerWormTowards(
      worm.targetHotspot,
      CONFIG.wormInboundSpeed,
      CONFIG.wormSteering * 0.8,
      delta
    );
    if (!wasInside && isInsideWorldBounds(worm.position.x, worm.position.z)) {
      broadcastWormRadio("Radio: worm sign. Contact inbound.");
    }
    if (distance <= CONFIG.wormWarningRadius * 1.35) {
      worm.state = "hunting";
      broadcastWormRadio("Radio: worm sign. It's under the dunes.");
    }
    return;
  }

  if (worm.state === "hunting") {
    if (hotspot) {
      trackWormTargetHotspot(hotspot.position, delta);
    } else {
      startWormRetreat();
      return;
    }

    if (!worm.targetHotspot || getSurfaceType(worm.targetHotspot.x, worm.targetHotspot.z) !== "sand") {
      startWormRetreat();
      return;
    }

    const distance = steerWormTowards(
      worm.targetHotspot,
      CONFIG.wormHuntingSpeed,
      CONFIG.wormSteering,
      delta
    );
    if (
      state.wormCooldown <= 0 &&
      hotspot.signLevel >= CONFIG.wormAttackMinSign &&
      distance <= CONFIG.wormAttackTriggerDistance
    ) {
      beginWormWarning();
    }
    return;
  }

  if (worm.state === "retreat") {
    if (!worm.targetHotspot) {
      startWormRetreat();
    }

    // It leaves a breach slowly at first: the window to run in and mount.
    steerWormTowards(
      worm.targetHotspot,
      CONFIG.wormRetreatSpeed * Math.min(1, 0.12 + ((worm.retreatTime || 0) / 10)),
      CONFIG.wormRetreatSteering,
      delta
    );

    // Same rule as the server: once clear of every player the worm dives rather
    // than crossing the whole desert to reach the edge.
    worm.retreatTime = (worm.retreatTime || 0) + delta;
    const clear = worm.retreatTime > 5
      && Math.hypot(worm.position.x - player.position.x, worm.position.z - player.position.z) > 420;
    if (clear || worm.retreatTime > 18 || !isInsideWorldBounds(worm.position.x, worm.position.z, -40)) {
      worm.state = "off_map";
      worm.velocity.set(0, 0, 0);
      setWormTargetHotspot(null);
    }
  }
}

export function beginDevour() {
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
    respawnAtBase({ applyMaulaLoadout: true });
  }
}

export function startNetworkWormDevour(data) {
  if (!data?.target) return;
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
  state.pvpDeathPose = 0;
  state.wormPhase = "devour";
  state.wormTimer = typeof data.devourDuration === "number"
    ? data.devourDuration
    : CONFIG.wormDevourDuration;
  state.wormShake = Math.max(state.wormShake, CONFIG.wormShakeBreach * 0.9);
  sfx.wormDevour.play({ volumeMultiplier: 1 });
}

export function applyNetworkWormState(data) {
  if (!data) return;
  const prevNetPhase = state.wormNetPhase;
  const prevNetState = state.wormNetState;
  state.wormNetVisualsEnabled = true;
  state.wormNetState = data.state ?? state.wormNetState;
  // Keep the ride in step with the server even if a ride event was missed.
  wormRide.riderId = data.riderId || null;
  if (data.rideSeat > 0) wormRide.seat = data.rideSeat;
  const selfId = mp.socket?.id;
  if (selfId && data.riderId === selfId) {
    if (wormRide.active) wormRide.left = data.rideLeft ?? wormRide.left;
    else startLocalRide(data.rideLeft, data.rideSeat);
  } else if (wormRide.active && mp.connected) {
    stopLocalRide("lost");
  }
  state.wormNetPhase = data.phase ?? state.wormNetPhase;
  state.wormNetTimer = typeof data.timer === "number" ? data.timer : state.wormNetTimer;
  if (data.breach && BREACH_STYLES.includes(data.breach.style)
      && Number.isFinite(data.breach.dirX) && Number.isFinite(data.breach.dirZ)) {
    breachStyle.kind = data.breach.style;
    breachStyle.dirX = data.breach.dirX;
    breachStyle.dirZ = data.breach.dirZ;
  }
  state.wormNetCooldown = typeof data.cooldown === "number" ? data.cooldown : state.wormNetCooldown;
  if (isLocalWormDeathPhase() && (data.phase === "devour" || data.phase === "recover")) {
    state.wormPhase = data.phase;
    state.wormTimer = typeof data.timer === "number" ? data.timer : state.wormTimer;
    state.wormCooldown = typeof data.cooldown === "number" ? data.cooldown : state.wormCooldown;
  }
  if (data.target) {
    const targetX = data.target.x ?? state.wormTarget.x;
    const targetZ = data.target.z ?? state.wormTarget.z;
    wormNetTarget.x = targetX;
    wormNetTarget.z = targetZ;
    // During the warning the circle glides to each update; any other time it snaps.
    wormNetTarget.glide = data.phase === "warning"
      && Math.hypot(targetX - state.wormTarget.x, targetZ - state.wormTarget.z) < 40;
    if (!wormNetTarget.glide) {
      state.wormTarget.set(targetX, state.wormTarget.y, targetZ);
      state.wormTarget.y = sampleGroundHeight(targetX, targetZ);
    }
  }
  if (typeof data.noisePressure === "number") {
    worm.noisePressure = data.noisePressure;
  }
  if (data.position) {
    worm.position.set(
      data.position.x ?? worm.position.x,
      worm.position.y,
      data.position.z ?? worm.position.z
    );
    worm.position.y = sampleGroundHeight(worm.position.x, worm.position.z);
  }
  if (data.velocity) {
    worm.velocity.set(
      data.velocity.x ?? worm.velocity.x,
      0,
      data.velocity.z ?? worm.velocity.z
    );
  }
  if (data.targetHotspot) {
    if (!worm.targetHotspot) worm.targetHotspot = new THREE.Vector3();
    worm.targetHotspot.set(
      data.targetHotspot.x ?? worm.targetHotspot.x,
      0,
      data.targetHotspot.z ?? worm.targetHotspot.z
    );
    worm.targetHotspot.y = sampleGroundHeight(worm.targetHotspot.x, worm.targetHotspot.z);
  } else {
    worm.targetHotspot = null;
  }
  if (mp.connected && prevNetPhase !== state.wormNetPhase && wormProximity() > 0) {
    if (state.wormNetPhase === "warning") {
      sfx.wormWarning.play({ volumeMultiplier: wormProximity() });
    } else if (state.wormNetPhase === "breach") {
      sfx.wormBreach.play({ volumeMultiplier: wormProximity() });
      emitNoiseImpulse(0.32 * wormProximity());
    }
  }
  if (mp.connected && prevNetState !== state.wormNetState) {
    if (prevNetState === "off_map" && state.wormNetState === "inbound") {
      broadcastWormRadio("Radio: worm sign. Contact inbound.");
    } else if (prevNetState !== "hunting" && state.wormNetState === "hunting") {
      broadcastWormRadio("Radio: worm sign. It's under the dunes.");
    }
  }
  if (typeof data.worldTime === "number") {
    if (state.serverWorldTimeBase === null || data.worldTime >= (state.serverWorldTimeBase - 0.05)) {
      state.serverWorldTimeBase = data.worldTime;
      state.serverWorldTimeStamp = performance.now() * 0.001;
    }
  }
}

export function applyNetworkWormStrike(data) {
  if (!data) return;
  const strikeId = Number(data.id);
  if (Number.isFinite(strikeId)) {
    if (strikeId <= mp.lastWormStrikeId) return;
    mp.lastWormStrikeId = strikeId;
  }
  const x = Number(data.x);
  const z = Number(data.z);
  const radius = Number(data.radius);
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(radius)) return;
  killTargetsInRadius({ x, z }, Math.max(0, radius), data.deathKind === "worm" ? "worm" : "fall");
}
