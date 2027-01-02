// Multiplayer noise sources, territories and persistent lure ownership.
const Attraction = require('../shared/worm-attraction');
const Pursuit = require('../shared/worm-pursuit');

function createWormTargeting({ worm, players, hears, noiseHotspots, getNearestTrackedPlayerDistance, spiceCarry, maxRunSpeed }) {
  function getLockedThumperHotspot() {
    if (worm.targetSource !== "thumper" || !worm.targetOwnerId) return null;
    const owner = players.get(worm.targetOwnerId);
    if (!owner?.thumperActive) return null;
    const thStrength = Attraction.thumperStrength(owner.thumperSignal || 0);
    return {
      x: owner.thumperX ?? owner.x,
      z: owner.thumperZ ?? owner.z,
      strength: Math.min(1, thStrength * Attraction.weight("thumper")),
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

  function sampleStrongestWormHotspot() {
    if (worm.phase === "devour" || worm.phase === "recover") return null;
    let strongest = null;

    const consider = (x, z, rawStrength, signLevel, source, radius = Infinity, ownerId = null) => {
      if (!Number.isFinite(x) || !Number.isFinite(z) || !hears(x, z)) return;
      const distance = Number.isFinite(radius) ? getNearestTrackedPlayerDistance(x, z) : 0;
      const score = Attraction.score(rawStrength, signLevel, distance, radius, strongest);
      if (score) strongest = { x, z, ...score, source, ownerId };
    };

    // Thumpers from all players (highest priority engineered lure)
    for (const p of players.values()) {
      if (!p.thumperActive) continue;
      const thStrength = Attraction.thumperStrength(p.thumperSignal || 0);
      consider(
        p.thumperX ?? p.x,
        p.thumperZ ?? p.z,
        thStrength * Attraction.weight("thumper"),
        thStrength,
        "thumper",
        260,
        p.id
      );
    }

    // Event hotspots (plume/atomic/etc)
    for (const hs of noiseHotspots) {
      const { strength, signLevel } = Attraction.eventStrength(hs);
      consider(hs.x, hs.z, strength, signLevel, hs.kind, hs.radius);
    }

    // Player actor noise/shield on sand
    for (const p of players.values()) {
      if (p.health <= 0) continue;
      if (p.surfaceType !== "sand") continue;
      const target = Pursuit.lead(p, p.vx || 0, p.vz || 0, maxRunSpeed);
      const strength = Attraction.actorStrength(p, spiceCarry(p) > 0, p.harvestActive);
      consider(target.x, target.z, strength, p.signLevel, "actor");
    }

    return strongest;
  }

  return function selectTarget(dt) {
    const strongest = sampleStrongestWormHotspot();
    worm.noisePressure = Attraction.nextPressure(worm.noisePressure, strongest?.strength ?? 0, dt);
    return getLockedThumperHotspot() || getLockedAtomicHotspot() || strongest;
  };
}

module.exports = { createWormTargeting };
