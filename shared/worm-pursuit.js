// Horizontal pursuit for the solo test simulation and authoritative server.
// Callers resolve contact along the travelled segment before applying a transition.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./tuning"), require("./world"));
  else root.WormPursuit = factory(root.GameTuning, root.GameWorld);
})(globalThis, function (T, World) {
  "use strict";
  const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
  const bound = value => Math.max(-World.CONFIG.walkLimit, Math.min(World.CONFIG.walkLimit, value));

  function lead(position, vx, vz, runSpeed) {
    const speed = Math.hypot(vx, vz);
    const distance = T.wormLeadDistance * Math.min(1, speed / Math.max(.001, runSpeed));
    return {
      x: bound(position.x + (speed > .5 ? vx / speed * distance : 0)),
      z: bound(position.z + (speed > .5 ? vz / speed * distance : 0)),
    };
  }

  function setTarget(worm, target) {
    worm.targetHotspot = target ? { x: Number(target.x) || 0, z: Number(target.z) || 0 } : null;
    worm.targetSource = target?.source || null;
    worm.targetOwnerId = target?.ownerId || null;
    if (target) worm.targetVelocity.x = worm.targetVelocity.z = 0;
  }

  function follow(point, target, rate, dt) {
    point.x = damp(point.x, target.x, rate, dt);
    point.z = damp(point.z, target.z, rate, dt);
  }

  function track(worm, target, dt) {
    if (!target) return;
    if (!worm.targetHotspot) return setTarget(worm, target);
    const point = worm.targetHotspot;
    const { x, z } = point;
    follow(point, target, T.wormHotspotTrackSharpness, dt);
    // Estimate velocity from the smoothed path for lunges.
    if (dt > 0) {
      const v = worm.targetVelocity;
      v.x = damp(v.x, (point.x - x) / dt, 6, dt);
      v.z = damp(v.z, (point.z - z) / dt, 6, dt);
    }
    worm.targetSource = target.source || worm.targetSource || null;
    worm.targetOwnerId = target.ownerId || worm.targetOwnerId || null;
  }

  // The next planted lure must still be pulsing after the previous attack's rest.
  function plantedDuration(cooldown) {
    return T.thumperDuration + Math.min(T.wormCooldownDuration, Math.max(0, cooldown));
  }

  function canSpawn(worm, hotspot, cooldown, now) {
    return cooldown <= 0 && !!hotspot && hotspot.signLevel >= T.wormAttackMinSign &&
      now - worm.lastSpawnTime >= T.wormCooldownDuration &&
      worm.noisePressure >= T.wormNoisePressureSpawnThreshold;
  }

  function spawnPoint(target, random = Math.random) {
    const angle = random() * Math.PI * 2;
    const distance = T.wormSpawnMinDistance + random() * (T.wormSpawnMaxDistance - T.wormSpawnMinDistance);
    return { x: target.x + Math.cos(angle) * distance, z: target.z + Math.sin(angle) * distance };
  }

  function retreatGoal(position, center, away, random = Math.random) {
    let x = away ? away.x : position.x - center.x;
    let z = away ? away.z : position.z - center.z;
    if (x * x + z * z < .001) {
      const angle = random() * Math.PI * 2;
      x = Math.cos(angle);
      z = Math.sin(angle);
    }
    const scale = T.wormOffMapTravelDistance / Math.hypot(x, z);
    return { x: position.x + x * scale, z: position.z + z * scale };
  }

  function beginRetreat(worm, goal, redirect = false) {
    setTarget(worm, goal);
    if (redirect && worm.state === "retreat") return;
    worm.state = "retreat";
    worm.retreatTime = 0;
    worm.noisePressure = Math.min(worm.noisePressure, .32);
  }

  function retreat(worm, dt, turn = 1) {
    // Leave a breach slowly so a rider has time to mount.
    worm.retreatTime ??= 0;
    const speed = T.wormRetreatSpeed * Math.min(1, .12 + worm.retreatTime / T.wormRetreatSlowSeconds);
    steer(worm, speed, T.wormRetreatSteering * turn, dt);
    worm.retreatTime += dt;
  }

  function shouldDive(worm, nearestDistance, insideBounds, reached = false) {
    return !insideBounds || worm.retreatTime > T.wormRetreatMaxSeconds ||
      (worm.retreatTime > T.wormRetreatMinSeconds && (reached || nearestDistance > T.wormRetreatClearDistance));
  }

  function steer(worm, speed, steering, dt) {
    const { position, velocity, targetHotspot } = worm;
    const dx = targetHotspot.x - position.x, dz = targetHotspot.z - position.z;
    const distance = Math.hypot(dx, dz);
    if (distance > .001) {
      const scale = speed / distance;
      velocity.x = damp(velocity.x, dx * scale, steering, dt);
      velocity.z = damp(velocity.z, dz * scale, steering, dt);
    } else {
      const decay = Math.exp(-steering * dt);
      velocity.x *= decay;
      velocity.z *= decay;
    }
    position.x += velocity.x * dt;
    position.z += velocity.z * dt;
    return distance;
  }

  function pursue(worm, hotspot, cooldown, dt, turn = 1) {
    const inbound = worm.state === "inbound";
    track(worm, hotspot, dt);
    // A distant worm can coast to the last signal. A hunter needs a live one.
    if (!worm.targetHotspot || (!inbound && !hotspot)) return "retreat";
    const lure = worm.targetSource === "thumper" || worm.targetSource === "plantedThumper";
    const inboundSpeed = lure ? T.wormThumperApproachSpeed : T.wormInboundSpeed;
    const distance = steer(worm, inbound ? inboundSpeed : T.wormHuntingSpeed,
      T.wormSteering * (inbound ? .8 : 1) * turn, dt);
    if (inbound) return distance <= T.wormWarningRadius * 1.35 ? "hunting" : null;
    if (cooldown <= 0 && hotspot.signLevel >= T.wormAttackMinSign &&
        distance <= T.wormAttackTriggerDistance) return "warning";
    return null;
  }

  function aimStrike(worm, hotspot, target, style, timer, dt, surfaceAt) {
    const progress = 1 - timer / T.wormWarningDuration;
    const lunge = style === "lunge";
    const lock = lunge ? T.wormChaseLockProgress : T.wormTargetLockProgress;
    if (!hotspot || progress >= lock) return;
    track(worm, hotspot, dt);
    if (lunge) {
      const aim = World.wormLeadPoint(worm.targetHotspot, worm.targetVelocity,
        timer + T.wormStrikeDelay + T.wormChaseLeadExtra, T.wormChaseLeadMax);
      if (surfaceAt(aim.x, aim.z) === "sand") follow(target, aim, T.wormChaseTrack, dt);
    } else {
      follow(target, worm.targetHotspot, T.wormHotspotTrackSharpness * (1 - progress / lock), dt);
    }
  }

  return Object.freeze({ lead, setTarget, track, plantedDuration, canSpawn, spawnPoint, pursue, aimStrike,
    retreatGoal, beginRetreat, retreat, shouldDive });
});
