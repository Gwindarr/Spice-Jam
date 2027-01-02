// Noise the player makes and the hotspots that draw the worm.
import * as THREE from "three";
import { CONFIG } from "../config.js";
import { isShieldOperational } from "../weapons/shield.js";
import { state } from "../state.js";
import { getSurfaceType, sampleGroundHeight } from "../world/arrakis/terrain.js";
import { getThumperHotspot } from "./thumper.js";

let player;
export function configureNoise(dependencies) {
  ({ player } = dependencies);
}

export function emitNoiseImpulse(amount) {
  state.noiseImpulse = THREE.MathUtils.clamp(state.noiseImpulse + amount, 0, 1);
}

function getNoiseHotspotDefaults(kind) {
  switch (kind) {
    case "atomic_holtzman":
      return { radius: 520, ttl: 28, signLevel: 0.98 };
    case "thumper":
      return { radius: 260, ttl: 1.0, signLevel: 0.92 };
    case "spice_blow":
      return { radius: 210, ttl: 10, signLevel: 0.72 };
    case "battle":
      return { radius: 130, ttl: 5, signLevel: 0.6 };
    case "gunfire":
      return { radius: CONFIG.raptorGunNoiseRadius, ttl: CONFIG.raptorGunNoiseSeconds, signLevel: 0.5 };
    default:
      return { radius: 120, ttl: 4, signLevel: 0.5 };
  }
}

export function emitNoiseHotspot(kind, position, strength = 1, opts = {}) {
  if (!position) return;
  const defaults = getNoiseHotspotDefaults(kind);
  const ttl = Math.max(0.05, opts.ttl ?? defaults.ttl);
  const hotspot = {
    kind,
    position: new THREE.Vector3(position.x, sampleGroundHeight(position.x, position.z), position.z),
    baseStrength: THREE.MathUtils.clamp(strength, 0, 1),
    signLevel: THREE.MathUtils.clamp(opts.signLevel ?? defaults.signLevel, 0, 1),
    radius: Math.max(1, opts.radius ?? defaults.radius),
    ttl,
    maxTtl: ttl,
  };
  state.noiseHotspots.push(hotspot);
  if (state.noiseHotspots.length > CONFIG.noiseHotspotMaxEvents) {
    state.noiseHotspots.splice(0, state.noiseHotspots.length - CONFIG.noiseHotspotMaxEvents);
  }
}

export function updateNoiseHotspots(delta) {
  for (let i = state.noiseHotspots.length - 1; i >= 0; i -= 1) {
    const hotspot = state.noiseHotspots[i];
    hotspot.ttl -= delta;
    if (hotspot.ttl <= 0) state.noiseHotspots.splice(i, 1);
  }
}

export function updateNoiseSystem(delta, movementState) {
  const { horizSpeed, crouchActive, runActive, slopeFactor = 0 } = movementState;
  const surfaceType = state.surfaceType;
  const shieldOperational = isShieldOperational();
  const speedRatio = THREE.MathUtils.clamp(horizSpeed / CONFIG.playerSpeed, 0, 1);
  const stanceMultiplier = crouchActive
    ? CONFIG.noiseCrouchMultiplier
    : runActive
      ? CONFIG.noiseRunMultiplier
      : CONFIG.noiseWalkMultiplier;
  const groundedMultiplier = player.userData.grounded ? 1 : CONFIG.noiseAirborneMultiplier;
  const surfaceMultiplier = surfaceType === "rock" ? CONFIG.noiseRockMultiplier : 1;
  const carryNoise = state.spiceCarry > 0 ? CONFIG.spiceCarryNoiseBonus * surfaceMultiplier : 0;
  const harvestNoise = state.harvestNode ? CONFIG.spiceHarvestNoiseBonus : 0;
  const shieldNoise = shieldOperational
    ? (surfaceType === "sand" ? CONFIG.shieldNoiseBonusSand : CONFIG.shieldNoiseBonusRock)
    : 0;
  // Struggling up a steep sand dune vibrates the ground more
  const slopeNoise = surfaceType === "sand" ? slopeFactor * CONFIG.slopeNoiseBoost * speedRatio : 0;
  const movementNoise = (speedRatio * stanceMultiplier * groundedMultiplier * surfaceMultiplier)
    + carryNoise
    + harvestNoise
    + shieldNoise
    + slopeNoise;
  const noiseTarget = THREE.MathUtils.clamp(movementNoise + state.noiseImpulse, 0, 1);
  const noiseResponse = noiseTarget > state.noiseLevel
    ? CONFIG.noiseRiseRate * (surfaceType === "rock" ? CONFIG.noiseRockMultiplier : 1)
    : CONFIG.noiseDecayRate;

  state.noiseLevel = THREE.MathUtils.damp(state.noiseLevel, noiseTarget, noiseResponse, delta);
  state.noiseImpulse = THREE.MathUtils.damp(state.noiseImpulse, 0, CONFIG.noiseImpulseDecayRate, delta);

  state.signLevel = WormAttraction.nextSign(state.signLevel, state.noiseLevel, surfaceType !== "rock",
    shieldOperational ? CONFIG.shieldSignFloorSand : 0, delta);

  state.surfaceType = surfaceType;
}

export function sampleStrongestNoiseHotspot() {
  if (state.wormPhase === "devour" || state.wormPhase === "recover") return null;

  let strongest = null;

  const considerHotspot = (position, rawStrength, signLevel, source, radius = Infinity) => {
    if (!position) return;
    if (source !== "actor" && getSurfaceType(position.x, position.z) !== "sand") return;

    const distance = Number.isFinite(radius)
      ? Math.hypot(position.x - player.position.x, position.z - player.position.z) : 0;
    const score = WormAttraction.score(rawStrength, signLevel, distance, radius, strongest);
    if (score) strongest = { x: position.x, z: position.z, ...score, source };
  };

  const thumperHotspot = getThumperHotspot();
  if (thumperHotspot) {
    // The vibration originates in the sand, regardless of where the player goes.
    considerHotspot(
      thumperHotspot.position,
      thumperHotspot.strength * WormAttraction.weight("thumper"),
      thumperHotspot.signLevel,
      thumperHotspot.dropped ? "thumper" : "plantedThumper"
    );
  }

  for (const hs of state.noiseHotspots) {
    const { strength, signLevel } = WormAttraction.eventStrength(hs);
    considerHotspot(hs.position, strength, signLevel, hs.kind, hs.radius);
  }

  // A planted decoy should draw the worm away from a fleeing player.
  if (strongest?.source === "plantedThumper") return strongest;

  if (state.surfaceType === "sand") {
    const { x, z } = player.userData.velocity;
    const target = WormPursuit.lead(player.position, x, z, CONFIG.playerSpeed * CONFIG.playerRunMultiplier);
    const actor = { noiseLevel: state.noiseLevel, signLevel: state.signLevel, shieldActive: isShieldOperational() };
    const strength = WormAttraction.actorStrength(actor, state.spiceCarry > 0, !!state.harvestNode);
    considerHotspot(target, strength, state.signLevel, "actor");
  }

  return strongest;
}
