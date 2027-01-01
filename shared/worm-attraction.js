// Solo and server share the response to noise. Each supplies its own eligible
// targets, distance to the listener, and rules for staying locked on a lure.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./tuning"));
  else root.WormAttraction = factory(root.GameTuning);
})(globalThis, function (tuning) {
  "use strict";
  const unit = value => Math.max(0, Math.min(1, value));
  const damp = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-rate * dt));

  function nextSign(current, noise, sand, shieldFloor, dt) {
    if (!sand) return damp(current, 0, tuning.noiseSignRockDecayRate, dt);
    const threshold = tuning.noiseSignThreshold;
    const exposure = unit((noise - threshold) / (1 - threshold));
    const target = Math.max(exposure ** tuning.noiseSignExposureCurve, shieldFloor);
    return damp(current, target, target > current ? tuning.noiseSignRiseRate : tuning.noiseSignDecayRate, dt);
  }

  function nextPressure(current, strength, dt) {
    const rate = strength > current ? tuning.wormNoisePressureRise : tuning.wormNoisePressureDecay;
    return damp(current, strength, rate, dt);
  }

  const movementStrength = noise => noise * 0.65;

  function shieldStrength(noise, sign) {
    return unit(Math.max(sign, movementStrength(noise) + tuning.shieldHotspotBonus));
  }

  function actorStrength(actor, carrying, harvesting) {
    const { noiseLevel, signLevel, shieldActive } = actor;
    const movement = movementStrength(noiseLevel) + (carrying ? 0.08 : 0) + (harvesting ? 0.12 : 0);
    return unit(Math.max(signLevel, movement, shieldActive ? shieldStrength(noiseLevel, signLevel) : 0));
  }

  function weight(kind) {
    switch (kind) {
      case "atomic_holtzman": return 1.15;
      case "thumper": return 1.05;
      case "spice_blow": return 0.92;
      case "battle": return 0.86;
      case "gunfire": return 0.9;
      default: return 1;
    }
  }

  function thumperStrength(signal) {
    return tuning.thumperAmbientStrength + (tuning.thumperPulseStrength - tuning.thumperAmbientStrength) * unit(signal);
  }

  function eventStrength(event) {
    const life = unit(event.ttl / Math.max(0.001, event.maxTtl));
    const fade = 0.28 + life * 0.72;
    return { strength: event.baseStrength * weight(event.kind) * fade, signLevel: event.signLevel * fade };
  }

  // Apply distance before saturation. On ties keep the first source.
  function score(raw, sign, distance, radius, strongest) {
    if (!Number.isFinite(distance)) return null;
    const falloff = Number.isFinite(radius) ? unit(1 - distance / Math.max(1, radius)) : 1;
    const strength = unit(raw * falloff);
    if (strength < tuning.wormHotspotMinIntensity || (strongest && strongest.strength >= strength)) return null;
    return { strength, signLevel: unit(sign * falloff) };
  }

  return Object.freeze({ nextSign, nextPressure, shieldStrength, actorStrength, weight, thumperStrength, eventStrength, score });
});
