// Every worm on the server. A wild worm hunts noise inside its own range and keeps away from
// the others; a player can climb onto a travelling worm and drive it anywhere. Two worms that
// touch jolt each other (see worm-rules.js). server.js only asks; every decision is made here.
const World = require('../shared/world');
const Rules = require('./game-rules');
const Tuning = require('../shared/tuning');
const WormRules = require('./worm-rules');

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const damp = (current, target, sharpness, dt) => current + ((target - current) * (1 - Math.exp(-sharpness * dt)));
const dist2 = (ax, az, bx, bz) => ((ax - bx) ** 2) + ((az - bz) ** 2);

const WORM_CFG = {
  noisePressureSpawnThreshold: Tuning.wormNoisePressureSpawnThreshold,
  noisePressureRise: Tuning.wormNoisePressureRise,
  noisePressureDecay: Tuning.wormNoisePressureDecay,
  hotspotMinIntensity: Tuning.wormHotspotMinIntensity,
  spawnMinDistance: Tuning.wormSpawnMinDistance,
  spawnMaxDistance: Tuning.wormSpawnMaxDistance,
  inboundSpeed: Tuning.wormInboundSpeed,
  huntingSpeed: Tuning.wormHuntingSpeed,
  retreatSpeed: Tuning.wormRetreatSpeed,
  steering: Tuning.wormSteering,
  retreatSteering: Tuning.wormRetreatSteering,
  attackTriggerDistance: Tuning.wormAttackTriggerDistance,
  offMapTravelDistance: Tuning.wormOffMapTravelDistance,
  // Riding: a player who reaches the travelling worm can mount and steer it.
  mountRange: Tuning.wormMountRange, mountBodyRange: Tuning.wormMountBodyRange,
  retreatSlowSeconds: 10, // the worm leaves a breach slowly: the window to run in and mount
  retreatMinSeconds: 5,
  retreatMaxSeconds: 18,
  retreatClearDistance: 420,
  inboundDuration: 2.2,
  warningDuration: Tuning.wormWarningDuration,
  breachDuration: Tuning.wormBreachDuration,
  strikeDelay: Tuning.wormStrikeDelay,
  strikeWindow: Tuning.wormStrikeWindow,
  devourDuration: Tuning.wormDevourDuration,
  recoverDuration: Tuning.wormRespawnDelayDuration,
  cooldownDuration: Tuning.wormCooldownDuration,
  killRadius: Tuning.wormKillRadius,
  mawRadius: Tuning.wormMawRadius, // the mouth itself stays deadly for the whole breach
  attackMinSign: Tuning.wormAttackMinSign,
  warningSignFloor: Tuning.wormWarningSignFloor,
  warningRadius: Tuning.wormWarningRadius,
  leadDistance: Tuning.wormLeadDistance,
  targetTrackSharpness: 4.6,
  targetLockProgress: Tuning.wormTargetLockProgress, // after this share of the warning the circle stops moving
  shieldHotspotBonus: Tuning.shieldHotspotBonus,
  maxNoiseHotspots: 32,
};

// players: the server's Map of players. noiseHotspots: its shared list. nodes(): the spice
// patches. emit(event, data) reaches every page. killPlayer(player, worm) and the other
// callbacks are the server's own rules for dying, thumpers and aircraft.
function createWorms({ count = 1, seed, terrain, players, noiseHotspots, nodes, emit, surfaceAt, worldTime,
    movedPayload, spiceCarry, maxRunSpeed, respawnSeconds, tickSeconds = 0.1,
    isSpawnProtected, consumeThumper, strikeCraft, killPlayer }) {
  const WORLD_HALF = World.CONFIG.worldSize * 0.5;
  const getWorldTimeSeconds = worldTime, getPlayerSpiceCarry = spiceCarry, consumePlayerThumper = consumeThumper;
  const PLAYER_MAX_RUN_SPEED = maxRunSpeed, SPICE_RESPAWN_SECONDS = respawnSeconds;
  const clampToPlayableBounds = value => clamp(value, -WORLD_HALF + 10, WORLD_HALF - 10);
  const isInsideWorldBounds = (x, z, padding = 0) => Math.max(Math.abs(x), Math.abs(z)) <= WORLD_HALF - padding;
  const ranged = count > 1; // with one worm everything behaves as it did before there were several
  const ranges = WormRules.ranges(count, World.CONFIG.raceSize, World.CONFIG.worldSize);
  const all = [];

  function getNoiseKindWeight(kind) {
    switch (kind) {
      case "atomic_holtzman": return 1.15;
      case "thumper": return 1.05;
      case "spice_blow": return 0.92;
      case "battle": return 0.86;
      case "gunfire": return 0.9;
      default: return 1.0;
    }
  }

  function getPlayerClusterCenter() {
    if (players.size === 0) return { x: 0, z: 0 };
    let sx = 0;
    let sz = 0;
    let n = 0;
    for (const p of players.values()) {
      if (p.health <= 0) continue;
      sx += p.x;
      sz += p.z;
      n += 1;
    }
    return n > 0 ? { x: sx / n, z: sz / n } : { x: 0, z: 0 };
  }

  function getNearestTrackedPlayerDistance(x, z) {
    let best = Infinity;
    for (const p of players.values()) {
      if (p.health <= 0) continue;
      const distance = Math.sqrt(dist2(x, z, p.x, p.z));
      if (distance < best) best = distance;
    }
    return best;
  }

  function pickWormTargetForPlayer(p) {
    const speed = Math.hypot(p.vx || 0, p.vz || 0);
    let dirX = 0;
    let dirZ = 0;
    if (speed > 0.5) {
      dirX = (p.vx || 0) / speed;
      dirZ = (p.vz || 0) / speed;
    }
    const leadDistance = WORM_CFG.leadDistance
      * clamp(speed / Math.max(0.001, PLAYER_MAX_RUN_SPEED), 0, 1);
    return {
      x: clampToPlayableBounds((p.x || 0) + (dirX * leadDistance)),
      z: clampToPlayableBounds((p.z || 0) + (dirZ * leadDistance)),
    };
  }

  function createWorm(id) {
    const size = WormRules.size(seed, id, Tuning), range = ranges[id];
    const radius = Tuning.wormBodyRadius * size, turn = WormRules.turnScale(size, Tuning);
    const owns = (x, z) => !ranged || WormRules.rangeAt(ranges, x, z) === id;
    const worm = {
      position: { x: 0, z: 0 },
      velocity: { x: 0, z: 0 },
      state: "off_map",
      phase: "idle",
      timer: 0,
      cooldown: 0,
      noisePressure: 0,
      target: { x: 0, z: 0 },
      targetHotspot: null,
      targetVelocity: { x: 0, z: 0 },
      targetSource: null,
      targetOwnerId: null,
      lastSpawnTime: -Infinity,
      strikeEventSent: false,
      strikeId: 0,
      heading: 0,     // last direction of travel, atan2(vx, vz)
      stun: 0,        // seconds left without steering after a collision
      stunSpeed: 1,   // share of ride speed allowed while stunned
      push: null,     // what is left of a shove from another worm
      fleeing: null,  // the worm it is breaking away from
    };

    function setWormTargetHotspot(target) {
      if (!target) {
        worm.targetHotspot = null;
        worm.targetSource = null;
        worm.targetOwnerId = null;
        return;
      }
      worm.targetHotspot = {
        x: Number(target.x) || 0,
        z: Number(target.z) || 0,
      };
      worm.targetVelocity.x = worm.targetVelocity.z = 0;
      worm.targetSource = target.source || null;
      worm.targetOwnerId = target.ownerId || null;
    }

    function trackWormTargetHotspot(target, dt) {
      if (!target) return;
      if (!worm.targetHotspot) {
        setWormTargetHotspot(target);
        return;
      }
      const fromX = worm.targetHotspot.x, fromZ = worm.targetHotspot.z;
      worm.targetHotspot.x = damp(worm.targetHotspot.x, target.x, WORM_CFG.targetTrackSharpness, dt);
      worm.targetHotspot.z = damp(worm.targetHotspot.z, target.z, WORM_CFG.targetTrackSharpness, dt);
      // How fast the target is moving, for choosing and aiming a lunge.
      if (dt > 0) {
        worm.targetVelocity.x = damp(worm.targetVelocity.x, (worm.targetHotspot.x - fromX) / dt, 6, dt);
        worm.targetVelocity.z = damp(worm.targetVelocity.z, (worm.targetHotspot.z - fromZ) / dt, 6, dt);
      }
      worm.targetSource = target.source || worm.targetSource || null;
      worm.targetOwnerId = target.ownerId || worm.targetOwnerId || null;
    }

    function getLockedThumperHotspot() {
      if (worm.targetSource !== "thumper" || !worm.targetOwnerId) return null;
      const owner = players.get(worm.targetOwnerId);
      if (!owner?.thumperActive) return null;
      const thStrength = clamp(0.52 + (0.48 * (owner.thumperSignal || 0)), 0, 1);
      return {
        x: owner.thumperX ?? owner.x,
        z: owner.thumperZ ?? owner.z,
        strength: clamp(thStrength * getNoiseKindWeight("thumper"), 0, 1),
        signLevel: thStrength,
        source: "thumper",
        ownerId: owner.id,
      };
    }

    function getLockedAtomicHotspot() {
      if (worm.targetSource !== "atomic_holtzman" || !worm.targetHotspot) return null;
      if (worm.state === "retreat" || worm.state === "off_map") return null;
      return {
        x: worm.targetHotspot.x,
        z: worm.targetHotspot.z,
        strength: 1,
        signLevel: 1,
        source: "atomic_holtzman",
      };
    }

    function spawnWormOutsideCluster(target, worldTime) {
      if (!target) return false;
      const originX = Number.isFinite(target.x) ? target.x : 0;
      const originZ = Number.isFinite(target.z) ? target.z : 0;
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const angle = Math.random() * Math.PI * 2;
        const distance = WORM_CFG.spawnMinDistance
          + (Math.random() * (WORM_CFG.spawnMaxDistance - WORM_CFG.spawnMinDistance));
        let x = originX + (Math.cos(angle) * distance);
        let z = originZ + (Math.sin(angle) * distance);
        if (ranged) {
          // Come up inside its own range and well clear of every other worm.
          const crowded = all.some(o => o !== api && o.worm.state !== "off_map"
            && Rules.distance({ x, z }, o.worm.position) < Tuning.wormKeepApart * 2);
          if ((!owns(x, z) || crowded) && attempt < 7) continue;
          if (crowded) return false;
          ({ x, z } = WormRules.clampToRange(range, x, z));
        }
        worm.position.x = x;
        worm.position.z = z;
        worm.velocity.x = 0;
        worm.velocity.z = 0;
        wormTrail.length = 0;
        leavingRiders.clear();
        worm.state = "inbound";
        worm.lastSpawnTime = worldTime;
        setWormTargetHotspot(target);
        return true;
      }
      return false;
    }

    function steerWormTowards(target, speed, steering, dt) {
      if (!target) return Infinity;
      const desiredX = target.x - worm.position.x;
      const desiredZ = target.z - worm.position.z;
      const distance = Math.hypot(desiredX, desiredZ);
      if (distance > 0.001) {
        const scale = speed / distance;
        const vx = desiredX * scale;
        const vz = desiredZ * scale;
        const alpha = 1 - Math.exp(-steering * dt);
        worm.velocity.x += (vx - worm.velocity.x) * alpha;
        worm.velocity.z += (vz - worm.velocity.z) * alpha;
      } else {
        const decay = Math.exp(-steering * dt);
        worm.velocity.x *= decay;
        worm.velocity.z *= decay;
      }
      worm.position.x += worm.velocity.x * dt;
      worm.position.z += worm.velocity.z * dt;
      recordWormTrail();
      return distance;
    }

    // Where the body lies behind the head: a point every body segment, the worm's length back.
    const wormTrail = [];
    // A leap starts on the back. Only a new contact with this worm is a hit.
    const leavingRiders = new Set();
    function recordWormTrail() {
      World.recordWormTrail(wormTrail, worm.position, Tuning);
    }

    // A player can mount from beside the head or from anywhere along the body.
    function isPlayerInMountReach(player) {
      if (Rules.distance(player, worm.position) <= WORM_CFG.mountRange) return true;
      return wormTrail.some(point => Rules.distance(player, point) <= WORM_CFG.mountBodyRange);
    }

    // How far behind the head the body passes closest to the player: the seat they take.
    function wormSeatFor(player) {
      let best = Infinity, seat = 0, arc = 0, prev = worm.position;
      for (const point of wormTrail) {
        arc += Rules.distance(prev, point);
        prev = point;
        const d = Rules.distance(player, point);
        if (d < best) { best = d; seat = arc; }
      }
      return clamp(seat, Tuning.wormBodySpacing, Tuning.wormSeatMax);
    }

    // The point on the body `seat` units behind the head.
    function wormSeatPoint(seat) {
      let prev = worm.position, left = seat;
      let yaw = Math.atan2(worm.velocity.x, worm.velocity.z);
      for (const point of wormTrail) {
        const step = Rules.distance(prev, point);
        if (step > 0) yaw = Math.atan2(prev.x - point.x, prev.z - point.z);
        if (step >= left && step > 0) {
          const t = left / step;
          return { x: prev.x + ((point.x - prev.x) * t), z: prev.z + ((point.z - prev.z) * t), yaw };
        }
        left -= step;
        prev = point;
      }
      return { x: prev.x, z: prev.z, yaw };
    }

    function isWormMountable() {
      return worm.phase === "idle" && !worm.riderId
        && ["inbound", "hunting", "retreat"].includes(worm.state);
    }

    function beginWormRide(player) {
      worm.state = "ridden";
      worm.riderId = player.id;
      worm.rideTime = 0;
      worm.stun = 0;
      worm.fleeing = null;
      worm.energy = Tuning.wormEnergyFull;
      worm.rideThrottle = 0;
      worm.rideSeat = wormSeatFor(player);
      const speed = Math.hypot(worm.velocity.x, worm.velocity.z);
      // Yaw uses the camera convention: forward is (-sin, -cos).
      worm.rideYaw = speed > 0.5 ? Math.atan2(-worm.velocity.x, -worm.velocity.z) : (player.rotY || 0);
      player.harvest = null;
      emit("wormRide", { wormId: id, riderId: player.id, maxSeconds: worm.energy, seat: worm.rideSeat });
    }

    // Ends a ride. The rider is left where they stand on the worm's back and comes down from
    // there: a leap carries them clear while the worm swims on, and a worm that tires, meets rock
    // or loses its rider dives where it is and sinks away under them.
    function endWormRide(reason) {
      const rider = players.get(worm.riderId);
      worm.riderId = null;
      if (rider) {
        if (reason === "jump") leavingRiders.add(rider.id);
        const seat = wormSeatPoint(worm.rideSeat || 0);
        const now = Date.now();
        rider.x = clampToPlayableBounds(seat.x);
        rider.z = clampToPlayableBounds(seat.z);
        rider.y = World.groundHeight(terrain, rider.x, rider.z) + Tuning.wormRiderHeight;
        rider.vx = 0;
        rider.vz = 0;
        rider.surfaceType = surfaceAt(rider.x, rider.z);
        rider.moveBudget = 3;
        rider.lastMoveAt = now;
        // They leave with the worm's speed and from its height, so allow both until they are down.
        rider.glideUntil = now + 5000;
        rider.glideFall = { y: rider.y + 10, start: now };
        emit("wormRide", {
          wormId: id, riderId: null, lastRiderId: rider.id, reason, x: rider.x, y: rider.y, z: rider.z,
          vx: worm.velocity.x, vz: worm.velocity.z,
        });
        emit("playerMoved", movedPayload(rider));
      } else {
        emit("wormRide", { wormId: id, riderId: null, reason });
      }
      setWormTargetHotspot(null);
      if (reason === "jump") {
        // The worm keeps going and dives once it is well clear, so it can be seen leaving.
        startWormRetreat();
        worm.retreatTime = WORM_CFG.retreatSlowSeconds;
      } else {
        worm.state = "off_map";
        worm.velocity.x = 0;
        worm.velocity.z = 0;
      }
      worm.cooldown = Math.max(worm.cooldown, 8);
    }

    // A ridden worm eats any spice patch its head passes over. The patch is gone for harvesters;
    // the usual respawn puts a new one somewhere else later.
    function feedRiddenWorm() {
      for (const node of nodes()) {
        if (!node.active || Rules.distance(worm.position, node) > Tuning.wormEatRadius) continue;
        node.active = false;
        node.remaining = 0;
        node.decayTimer = -1;
        node.respawnTimer = SPICE_RESPAWN_SECONDS;
        const before = worm.energy;
        worm.energy = World.wormFeed(worm.energy, node.type, Tuning);
        emit("nodeHarvested", node.id);
        emit("spiceNodeSync", node);
        emit("wormAte", { wormId: id, nodeId: node.id, riderId: worm.riderId, gain: worm.energy - before, energy: worm.energy });
      }
    }

    function tickRiddenWorm(dt) {
      const rider = players.get(worm.riderId);
      if (!rider || rider.health <= 0) { endWormRide("lost"); return; }
      worm.rideTime += dt;
      // After a collision the driver has no say for a moment. Otherwise the worm shies from
      // a head-on meeting by itself, which the driver can steer against.
      const throttle = worm.stun > 0 ? 0 : worm.rideThrottle;
      const yaw = worm.rideYaw + (worm.stun > 0 ? 0 : headonShy());
      worm.energy -= dt * World.wormEnergyDrain(throttle, Tuning);
      if (worm.energy <= 0) { endWormRide("spent"); return; }
      const before = { x: worm.position.x, z: worm.position.z };
      applyPush(dt);
      World.stepWormRide(worm, yaw, throttle, dt, Tuning, worm.energy, turn);
      // A worm stunned by a head-on stays slow until it has its wits back.
      const limit = worm.stun > 0 ? Tuning.wormRideSpeed * worm.stunSpeed : Infinity;
      const pace = Math.hypot(worm.velocity.x, worm.velocity.z);
      if (pace > limit) { worm.velocity.x *= limit / pace; worm.velocity.z *= limit / pace; }
      worm.position.x = clampToPlayableBounds(worm.position.x);
      worm.position.z = clampToPlayableBounds(worm.position.z);
      // Worms cannot cross rock: reaching it throws the rider.
      if (surfaceAt(worm.position.x, worm.position.z) === "rock") {
        worm.position.x = before.x;
        worm.position.z = before.z;
        endWormRide("rock");
        return;
      }
      recordWormTrail();
      checkRunovers(before.x, before.z);
      feedRiddenWorm();
      const seat = wormSeatPoint(worm.rideSeat);
      rider.x = seat.x;
      rider.z = seat.z;
      rider.y = World.groundHeight(terrain, rider.x, rider.z) + Tuning.wormRiderHeight;
      const speed = Math.hypot(worm.velocity.x, worm.velocity.z);
      rider.vx = Math.sin(seat.yaw) * speed;
      rider.vz = Math.cos(seat.yaw) * speed;
      rider.rotY = seat.yaw;
      rider.surfaceType = "rock"; // carried: makes no noise of their own
      rider.serverSign = 0;
      rider.moveTime = getWorldTimeSeconds();
      emit("playerMoved", movedPayload(rider));
    }

    // away: leave in this direction (from another worm) instead of away from the players.
    function startWormRetreat(away = null) {
      const clusterCenter = getPlayerClusterCenter();
      let dirX = away ? away.x : worm.position.x - clusterCenter.x;
      let dirZ = away ? away.z : worm.position.z - clusterCenter.z;
      if ((dirX * dirX) + (dirZ * dirZ) < 0.001) {
        const angle = Math.random() * Math.PI * 2;
        dirX = Math.cos(angle);
        dirZ = Math.sin(angle);
      }
      const length = Math.hypot(dirX, dirZ) || 1;
      dirX = (dirX / length) * WORM_CFG.offMapTravelDistance;
      dirZ = (dirZ / length) * WORM_CFG.offMapTravelDistance;
      const goal = { x: worm.position.x + dirX, z: worm.position.z + dirZ };
      setWormTargetHotspot(ranged ? WormRules.clampToRange(range, goal.x, goal.z, 60) : goal);
      if (away && worm.state === "retreat") return; // already leaving: only the heading changes
      worm.state = "retreat";
      worm.retreatTime = 0;
      worm.noisePressure = Math.min(worm.noisePressure, 0.32);
    }

    // How the worm comes up. The kill circle is the same size for every style, but a lunge
    // keeps aiming ahead of a runner where the others settle on a spot early.
    function beginWormWarning() {
      const speed = Math.hypot(worm.velocity.x, worm.velocity.z);
      const angle = Math.random() * Math.PI * 2;
      worm.breach = {
        style: World.wormAttackStyle(Math.hypot(worm.targetVelocity.x, worm.targetVelocity.z), Math.random(), Math.random(), Tuning),
        dirX: speed > 0.5 ? worm.velocity.x / speed : Math.cos(angle),
        dirZ: speed > 0.5 ? worm.velocity.z / speed : Math.sin(angle),
      };
      worm.target.x = worm.position.x;
      worm.target.z = worm.position.z;
      worm.velocity.x = 0;
      worm.velocity.z = 0;
      worm.phase = "warning";
      worm.timer = WORM_CFG.warningDuration;
      worm.strikeEventSent = false;
      worm.noisePressure *= 0.72;
    }

    function emitWormStrikeEvent() {
      if (worm.strikeEventSent) return;
      worm.strikeEventSent = true;
      worm.strikeId += 1;
      emit("wormStrike", {
        wormId: id,
        id: worm.strikeId,
        x: worm.target.x,
        z: worm.target.z,
        radius: WORM_CFG.killRadius * size,
        deathKind: "worm",
        worldTime: getWorldTimeSeconds(),
      });
    }

    function anchorWormAtStrikeTarget() {
      wormTrail.length = 0;
      worm.position.x = worm.target.x;
      worm.position.z = worm.target.z;
      worm.velocity.x = 0;
      worm.velocity.z = 0;
    }

    function emitWormDevourStart(target) {
      emit("wormDevourStart", {
        wormId: id,
        victimId: target.id,
        start: { x: target.x, y: target.y, z: target.z, rotY: target.rotY },
        target: { x: worm.target.x, z: worm.target.z },
        devourDuration: WORM_CFG.devourDuration,
        recoverDuration: WORM_CFG.recoverDuration,
        worldTime: getWorldTimeSeconds(),
      });
    }

    function sampleStrongestWormHotspot() {
      if (worm.phase === "devour" || worm.phase === "recover") return null;
      let strongest = null;

      const consider = (x, z, rawStrength, signLevel, source, radius = Infinity, ownerId = null) => {
        if (!Number.isFinite(x) || !Number.isFinite(z) || !owns(x, z)) return;
        let falloff = 1;
        if (Number.isFinite(radius)) {
          const nearestPlayerDistance = getNearestTrackedPlayerDistance(x, z);
          if (!Number.isFinite(nearestPlayerDistance)) return;
          falloff = clamp(1 - (nearestPlayerDistance / Math.max(1, radius)), 0, 1);
          if (falloff <= 0) return;
        }
        const strength = clamp(rawStrength * falloff, 0, 1);
        if (strength < WORM_CFG.hotspotMinIntensity) return;
        if (strongest && strongest.strength >= strength) return;
        strongest = {
          x, z,
          strength,
          signLevel: clamp(signLevel * falloff, 0, 1),
          source,
          ownerId,
        };
      };

      // Thumpers from all players (highest priority engineered lure)
      for (const p of players.values()) {
        if (!p.thumperActive) continue;
        const thStrength = clamp(0.52 + (0.48 * (p.thumperSignal || 0)), 0, 1);
        consider(
          p.thumperX ?? p.x,
          p.thumperZ ?? p.z,
          thStrength * getNoiseKindWeight("thumper"),
          thStrength,
          "thumper",
          260,
          p.id
        );
      }

      // Event hotspots (plume/atomic/etc)
      for (const hs of noiseHotspots) {
        const life = clamp(hs.ttl / Math.max(0.001, hs.maxTtl), 0, 1);
        const lifeScale = 0.28 + (life * 0.72);
        consider(
          hs.x,
          hs.z,
          hs.baseStrength * getNoiseKindWeight(hs.kind) * lifeScale,
          hs.signLevel * lifeScale,
          hs.kind,
          hs.radius
        );
      }

      // Player actor noise/shield on sand
      for (const p of players.values()) {
        if (p.health <= 0) continue;
        if (p.surfaceType !== "sand") continue;
        const target = pickWormTargetForPlayer(p);
        const shieldStrength = p.shieldActive
          ? clamp(Math.max(p.signLevel, (p.noiseLevel * 0.65) + WORM_CFG.shieldHotspotBonus), 0, 1)
          : 0;
        const strength = clamp(
          Math.max(
            p.signLevel,
            (p.noiseLevel * 0.65)
    	          + (getPlayerSpiceCarry(p) > 0 ? 0.08 : 0)
              + (p.harvestActive ? 0.12 : 0),
            shieldStrength
          ),
          0,
          1
        );
        consider(target.x, target.z, strength, p.signLevel, "actor");
      }

      return strongest;
    }

    function devour(victims) {
      anchorWormAtStrikeTarget();
      worm.phase = "devour";
      worm.timer = WORM_CFG.devourDuration;
      for (const victim of victims) killPlayer(victim, api);
    }

    function checkRunovers(x, z) {
      if (x === worm.position.x && z === worm.position.z) return false;
      const hunting = worm.state === "inbound" || worm.state === "hunting";
      const victims = [];
      for (const p of players.values()) {
        if (p.id === worm.riderId || p.health <= 0) continue;
        const leaving = leavingRiders.has(p.id);
        if (!leaving && (p.surfaceType !== "sand" || isSpawnProtected(p))) continue;
        const head = World.wormHeadContact(x, z, worm.position, p, size, Tuning);
        if (!head && !World.wormBodyContact(worm.position, wormTrail, p, size, Tuning)) {
          if (leaving) leavingRiders.delete(p.id);
          continue;
        }
        if (leaving) continue;
        if (hunting && head) victims.push(p);
        else killPlayer(p, api, true);
      }
      if (!victims.length) return false;
      worm.target.x = worm.position.x;
      worm.target.z = worm.position.z;
      devour(victims);
      return true;
    }

    function tickWorm(dt) {
      worm.cooldown = Math.max(0, worm.cooldown - dt);
      worm.stun = Math.max(0, worm.stun - dt);
      const strongestHotspot = sampleStrongestWormHotspot();
      const lockedHotspot = getLockedThumperHotspot() || getLockedAtomicHotspot();
      const hotspot = lockedHotspot || strongestHotspot;
      const hotspotStrength = strongestHotspot ? strongestHotspot.strength : 0;
      const response = hotspotStrength > worm.noisePressure
        ? WORM_CFG.noisePressureRise
        : WORM_CFG.noisePressureDecay;
      worm.noisePressure = damp(worm.noisePressure, hotspotStrength, response, dt);

      if (worm.phase === "idle" && worm.state === "ridden") {
        tickRiddenWorm(dt);
        return;
      }

      if (worm.phase === "idle") {
        const worldTime = getWorldTimeSeconds();
        if (worm.state !== "off_map") {
          applyPush(dt);
          // Wild worms are territorial: one that finds another worm close breaks off and leaves.
          const near = ranged ? nearestOther() : null;
          if (near && near.gap < Tuning.wormKeepApart && worm.fleeing !== near.other) {
            worm.fleeing = near.other;
            startWormRetreat(near.away);
          }
        }
        if (worm.state === "off_map") {
          worm.fleeing = null;
          setWormTargetHotspot(null);
          worm.velocity.x = 0;
          worm.velocity.z = 0;
          if (
            worm.cooldown <= 0 &&
            hotspot &&
            hotspot.signLevel >= WORM_CFG.attackMinSign &&
            (worldTime - worm.lastSpawnTime) >= WORM_CFG.cooldownDuration &&
            worm.noisePressure >= WORM_CFG.noisePressureSpawnThreshold
          ) {
            spawnWormOutsideCluster(hotspot, worldTime);
          }
          return;
        }

        const { x: fromX, z: fromZ } = worm.position;
        if (worm.state === "inbound") {
          if (hotspot) {
            trackWormTargetHotspot(hotspot, dt);
          }
          if (!worm.targetHotspot) {
            startWormRetreat();
            return;
          }
          const distance = steerWormTowards(
            worm.targetHotspot,
            WORM_CFG.inboundSpeed,
            WORM_CFG.steering * 0.8 * turn,
            dt
          );
          if (checkRunovers(fromX, fromZ)) return;
          if (distance <= WORM_CFG.warningRadius * 1.35) {
            worm.state = "hunting";
          }
          return;
        }

        if (worm.state === "hunting") {
          if (hotspot) {
            trackWormTargetHotspot(hotspot, dt);
          } else {
            startWormRetreat();
            return;
          }
          if (!worm.targetHotspot) {
            startWormRetreat();
            return;
          }
          const distance = steerWormTowards(
            worm.targetHotspot,
            WORM_CFG.huntingSpeed,
            WORM_CFG.steering * turn,
            dt
          );
          if (checkRunovers(fromX, fromZ)) return;
          if (
            worm.cooldown <= 0 &&
            hotspot.signLevel >= WORM_CFG.attackMinSign &&
            distance <= WORM_CFG.attackTriggerDistance
          ) {
            beginWormWarning();
          }
          return;
        }

        if (worm.state === "retreat") {
          if (!worm.targetHotspot) {
            startWormRetreat();
          }
          steerWormTowards(
            worm.targetHotspot,
            WORM_CFG.retreatSpeed * Math.min(1, 0.12 + ((worm.retreatTime || 0) / WORM_CFG.retreatSlowSeconds)),
            WORM_CFG.retreatSteering * turn,
            dt
          );
          checkRunovers(fromX, fromZ);
          // On a big map the edge can be a long way off: once the worm has put distance
          // between itself and every player it dives instead of crossing the whole desert.
          worm.retreatTime = (worm.retreatTime || 0) + dt;
          const clear = worm.retreatTime > WORM_CFG.retreatMinSeconds
            && getNearestTrackedPlayerDistance(worm.position.x, worm.position.z) > WORM_CFG.retreatClearDistance;
          const reached = ranged && worm.retreatTime > WORM_CFG.retreatMinSeconds
            && Rules.distance(worm.position, worm.targetHotspot) < 30;
          if (clear || reached || worm.retreatTime > WORM_CFG.retreatMaxSeconds
              || !isInsideWorldBounds(worm.position.x, worm.position.z, -40)) {
            worm.state = "off_map";
            worm.velocity.x = 0;
            worm.velocity.z = 0;
            setWormTargetHotspot(null);
          }
        }
        return;
      }

      if (worm.phase === "warning") {
        const warningProgress = 1 - (worm.timer / WORM_CFG.warningDuration);
        const lunge = worm.breach?.style === "lunge";
        if (lunge && hotspot && warningProgress < Tuning.wormChaseLockProgress) {
          trackWormTargetHotspot(hotspot, dt);
          if (worm.targetHotspot) {
            const aim = World.wormLeadPoint(worm.targetHotspot, worm.targetVelocity,
              worm.timer + WORM_CFG.strikeDelay + Tuning.wormChaseLeadExtra, Tuning.wormChaseLeadMax);
            if (surfaceAt(aim.x, aim.z) === "sand") {
              worm.target.x = damp(worm.target.x, aim.x, Tuning.wormChaseTrack, dt);
              worm.target.z = damp(worm.target.z, aim.z, Tuning.wormChaseTrack, dt);
            }
          }
        } else if (!lunge && hotspot && warningProgress < WORM_CFG.targetLockProgress) {
          trackWormTargetHotspot(hotspot, dt);
          if (worm.targetHotspot) {
            // Follow less and less as the lock nears, so the circle settles instead of chasing.
            const follow = WORM_CFG.targetTrackSharpness * (1 - (warningProgress / WORM_CFG.targetLockProgress));
            worm.target.x = damp(worm.target.x, worm.targetHotspot.x, follow, dt);
            worm.target.z = damp(worm.target.z, worm.targetHotspot.z, follow, dt);
          }
        }
      }

      if (worm.phase === "breach") {
        const breachElapsed = WORM_CFG.breachDuration - worm.timer;
    	    const strikeActive = breachElapsed >= WORM_CFG.strikeDelay
    	      && breachElapsed <= (WORM_CFG.strikeDelay + WORM_CFG.strikeWindow);
    	    const mawActive = breachElapsed > (WORM_CFG.strikeDelay + WORM_CFG.strikeWindow);
    	    if (strikeActive || mawActive) {
    	      if (strikeActive) emitWormStrikeEvent();
    	      const victims = [];
          const killRadius = (strikeActive ? WORM_CFG.killRadius : WORM_CFG.mawRadius) * size;
          const killR2 = killRadius * killRadius;
          strikeCraft(worm.target, killRadius, (x, z) => surfaceAt(x, z) === "sand", strikeActive);
          for (const p of players.values()) {
            if (strikeActive && p.thumperActive && dist2(p.thumperX ?? p.x, p.thumperZ ?? p.z, worm.target.x, worm.target.z) <= killR2) {
              consumePlayerThumper(p);
            }
            if (p.health <= 0 || p.surfaceType !== "sand") continue;
            if (isSpawnProtected(p)) continue;
            if (dist2(p.x, p.z, worm.target.x, worm.target.z) <= killR2) {
              victims.push(p);
            }
          }
          if (victims.length > 0) {
            devour(victims);
            return;
          }
        }
      }

      if (worm.phase === "devour" || worm.phase === "recover") {
        anchorWormAtStrikeTarget();
      }

      worm.timer = Math.max(0, worm.timer - dt);
      if (worm.timer > 0) return;

      if (worm.phase === "warning") {
        worm.phase = "breach";
        worm.timer = WORM_CFG.breachDuration;
        return;
      }
      if (worm.phase === "breach") {
        anchorWormAtStrikeTarget();
        worm.phase = "idle";
        worm.cooldown = WORM_CFG.cooldownDuration;
        startWormRetreat();
        return;
      }
      if (worm.phase === "devour") {
        anchorWormAtStrikeTarget();
        worm.phase = "recover";
        worm.timer = WORM_CFG.recoverDuration;
        return;
      }
      if (worm.phase === "recover") {
        anchorWormAtStrikeTarget();
        worm.phase = "idle";
        worm.cooldown = WORM_CFG.cooldownDuration;
        startWormRetreat();
      }
    }

    // The body as the collision rules want it. A worm standing up out of the sand has no trail.
    function body() {
      const speed = Math.hypot(worm.velocity.x, worm.velocity.z);
      if (speed > 0.5) worm.heading = Math.atan2(worm.velocity.x, worm.velocity.z);
      return { head: worm.position, heading: worm.heading, radius, trail: worm.phase === "idle" ? wormTrail : [] };
    }

    // The closest other worm on the surface: the gap between the bodies and the way to leave.
    function nearestOther() {
      let best = null;
      for (const other of all) {
        if (other === api || other.worm.state === "off_map") continue;
        const c = WormRules.contact(body(), other.body(), Tuning);
        if (!best || c.gap < best.gap) best = { gap: c.gap, away: c.normal, other };
      }
      return best;
    }

    function headonShy() {
      let veer = 0;
      for (const other of all) {
        if (other === api || other.worm.state === "off_map" || other.worm.phase !== "idle") continue;
        const v = WormRules.headonVeer(body(), other.body(), Tuning);
        if (Math.abs(v) > Math.abs(veer)) veer = v;
      }
      return veer;
    }

    // A shove is spread over a few ticks so the worm is seen to move, not jump. Never onto rock.
    function applyPush(dt) {
      if (!worm.push) return;
      const share = Math.min(1, dt * 4);
      const x = clampToPlayableBounds(worm.position.x + worm.push.x * share);
      const z = clampToPlayableBounds(worm.position.z + worm.push.z * share);
      if (surfaceAt(x, z) === "rock") { worm.push = null; return; }
      worm.position.x = x;
      worm.position.z = z;
      worm.push.x *= 1 - share;
      worm.push.z *= 1 - share;
      if (Math.hypot(worm.push.x, worm.push.z) < 0.5) worm.push = null;
    }

    // Moved out of another worm's body at once, so two worms never pass through each other.
    function shove(x, z) {
      if (worm.phase !== "idle" || surfaceAt(worm.position.x + x, worm.position.z + z) === "rock") return;
      worm.position.x = clampToPlayableBounds(worm.position.x + x);
      worm.position.z = clampToPlayableBounds(worm.position.z + z);
    }

    // The effect of a collision (worm-rules outcome). away points from the other worm to this one.
    // A worm standing up out of the sand is not moved.
    function jolt(effect, away, kind) {
      if (worm.phase !== "idle" || worm.state === "off_map") return;
      const speed = Math.hypot(worm.velocity.x, worm.velocity.z);
      const fx = speed > 0.5 ? worm.velocity.x / speed : Math.sin(worm.heading);
      const fz = speed > 0.5 ? worm.velocity.z / speed : Math.cos(worm.heading);
      worm.velocity.x *= effect.speedKeep;
      worm.velocity.z *= effect.speedKeep;
      if (effect.recoil) worm.push = { x: -fx * effect.recoil, z: -fz * effect.recoil };
      if (worm.state !== "ridden") { worm.fleeing = null; startWormRetreat(away); return; }
      worm.stun = Math.max(worm.stun, effect.stun);
      worm.stunSpeed = effect.speedKeep;
      worm.energy -= effect.energy;
      // With no driver's hand on it the worm turns aside: a little after a glancing touch,
      // sharply after a head-on, to whichever side is further from the other worm.
      const side = (fx * away.z) - (fz * away.x) < 0 ? -1 : 1;
      const tx = kind === "headon" ? (fx * 0.3) - (fz * side) : fx + (away.x * 0.6);
      const tz = kind === "headon" ? (fz * 0.3) + (fx * side) : fz + (away.z * 0.6);
      worm.rideYaw = Math.atan2(-tx, -tz);
    }

    function steer(yaw, throttle) {
      if (worm.stun > 0) return;
      if (Rules.finite(yaw)) worm.rideYaw = yaw;
      worm.rideThrottle = [-1, 1, 2].includes(throttle) ? throttle : 0;
    }

    // How close the player is to climbing on: the head or the nearest part of the body.
    function reachDistance(player) {
      return Math.min(Rules.distance(player, worm.position), ...wormTrail.map(point => Rules.distance(player, point)));
    }

    // Wake for a lure placed in this worm's range. wake: come even if it is still resting.
    function alert(target, wake) {
      if (worm.phase !== "idle") return;
      if (worm.state === "off_map" && (wake || worm.cooldown <= 0)) {
        if (wake) worm.cooldown = 0;
        worm.noisePressure = Math.max(worm.noisePressure, WORM_CFG.noisePressureSpawnThreshold);
        spawnWormOutsideCluster(target, getWorldTimeSeconds());
      } else if ((worm.state === "inbound" || worm.state === "hunting")
          && (target.source !== "atomic_holtzman" || worm.targetSource !== "atomic_holtzman")) {
        trackWormTargetHotspot(target, tickSeconds);
      }
    }

    function reset() {
      if (worm.riderId) endWormRide("spent");
      Object.assign(worm, { state: "off_map", phase: "idle", noisePressure: 0, timer: 0, cooldown: 0, stun: 0, push: null, fleeing: null });
      setWormTargetHotspot(null);
      wormTrail.length = 0;
      leavingRiders.clear();
    }

    // What the pages are told about this worm: the fields wormSync always had, plus wormId.
    function sync() {
      return {
        wormId: id,
        position: { x: worm.position.x, z: worm.position.z },
        velocity: { x: worm.velocity.x, z: worm.velocity.z },
        state: worm.state,
        phase: worm.phase,
        timer: worm.timer,
        cooldown: worm.cooldown,
        noisePressure: worm.noisePressure,
        target: { x: worm.target.x, z: worm.target.z },
        targetHotspot: worm.targetHotspot ? { ...worm.targetHotspot } : null,
        breach: worm.breach || null,
        riderId: worm.riderId || null,
        rideSeat: worm.riderId ? worm.rideSeat : 0,
        rideLeft: worm.riderId ? Math.max(0, worm.energy) : 0,
        worldTime: getWorldTimeSeconds(),
      };
    }
    const full = () => ({ ...sync(), id, size, range, energy: worm.riderId ? Math.max(0, worm.energy) : null, stun: worm.stun });

    const api = { id, size, range, radius, worm, body, tick: tickWorm, sync, full, reset, alert, steer, shove, jolt, reachDistance,
      mountable: isWormMountable, inReach: isPlayerInMountReach, beginRide: beginWormRide, endRide: endWormRide,
      emitDevourStart: emitWormDevourStart };
    return api;
  }

  for (let id = 0; id < count; id += 1) all.push(createWorm(id));

  // Two worms touching: push the heads apart, then (not more than once every little while for
  // the same pair) jolt them both.
  const joltedAt = new Map();
  function tickContacts() {
    const now = getWorldTimeSeconds();
    for (let i = 0; i < all.length; i += 1) {
      for (let j = i + 1; j < all.length; j += 1) {
        const a = all[i], b = all[j];
        if (a.worm.state === "off_map" || b.worm.state === "off_map") continue;
        const c = WormRules.contact(a.body(), b.body(), Tuning);
        if (c.gap > 0) continue;
        // A worm standing in a breach does not give way: the other takes the whole push.
        // Clearing one touching point can leave another, so look again a few times.
        const fixedA = a.worm.phase !== "idle", fixedB = b.worm.phase !== "idle";
        for (let pass = 0, at = c; pass < 4 && at.gap < 0; pass += 1, at = WormRules.contact(a.body(), b.body(), Tuning)) {
          const total = at.push.a + at.push.b + 0.01;
          const moveA = fixedB ? total : at.push.a + 0.01, moveB = fixedA ? total : at.push.b + 0.01;
          a.shove(at.normal.x * moveA, at.normal.z * moveA);
          b.shove(-at.normal.x * moveB, -at.normal.z * moveB);
        }
        const key = i + ":" + j;
        if (now - (joltedAt.get(key) ?? -Infinity) < Tuning.wormJoltCooldown) continue;
        joltedAt.set(key, now);
        const effect = WormRules.outcome(c.kind, a.size, b.size, Tuning);
        a.jolt(effect.a, c.normal, c.kind);
        b.jolt(effect.b, { x: -c.normal.x, z: -c.normal.z }, c.kind);
        emit("wormJolt", { wormIds: [a.id, b.id], kind: c.kind,
          x: (a.worm.position.x + b.worm.position.x) / 2, z: (a.worm.position.z + b.worm.position.z) / 2,
          stun: { [a.id]: effect.a.stun, [b.id]: effect.b.stun } });
      }
    }
  }

  function tick(dt) {
    for (let i = noiseHotspots.length - 1; i >= 0; i -= 1) {
      noiseHotspots[i].ttl -= dt;
      if (noiseHotspots[i].ttl <= 0) noiseHotspots.splice(i, 1);
    }
    for (const w of all) w.tick(dt);
    if (ranged) tickContacts();
  }

  const driving = playerId => all.find(w => w.worm.riderId === playerId) || null;

  return {
    all, ranges, tick, driving,
    // The nearest worm the player can climb onto. One worm each.
    mount(player) {
      if (driving(player.id)) return false;
      const near = all.filter(w => w.mountable() && w.inReach(player))
        .sort((p, q) => p.reachDistance(player) - q.reachDistance(player))[0];
      if (near) near.beginRide(player);
      return Boolean(near);
    },
    steer(playerId, yaw, throttle) { driving(playerId)?.steer(yaw, throttle); },
    dismount(playerId) { const w = driving(playerId); if (w && w.worm.rideTime > 0.6) w.endRide("jump"); },
    drop(playerId, reason) { driving(playerId)?.endRide(reason); },
    // A lure (thumper, shield blast) wakes the worm whose range it is in.
    alert(target, wake = false) { all[WormRules.rangeAt(ranges, target.x, target.z)].alert(target, wake); },
    // Overlapping funnels use the strongest current, never the sum of two pulls.
    sandFlow(player) {
      if (player.surfaceType !== "sand" || player.vehicle) return null;
      let flow = null;
      for (const { worm, size } of all) {
        if (worm.phase !== "warning" && worm.phase !== "breach") continue;
        const distance = Rules.distance(player, worm.target);
        const speed = World.wormSandSpeed(distance, size, worm.phase, worm.timer, Tuning);
        if (speed > (flow?.speed ?? 0)) flow = { target: worm.target, speed };
      }
      return flow;
    },
    threatens(player, radius) {
      const near = point => point && dist2(player.x, player.z, point.x, point.z) <= radius * radius;
      return all.some(({ worm }) => worm.phase === "warning" || worm.phase === "breach" ? near(worm.target)
        : worm.state === "hunting" && near(worm.targetHotspot));
    },
    reset() { for (const w of all) w.reset(); joltedAt.clear(); },
    first: () => all[0].sync(),          // the single-worm message older pages understand
    state: () => all.map(w => w.full()), // every worm
  };
}

module.exports = { createWorms, WORM_CFG };
