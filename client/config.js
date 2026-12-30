// Tunable numbers and page settings. Imports no game module, so anything may import it.
import * as THREE from "three";

export const MOON_RENDER_LAYER = 1;

export const CONFIG = {
  ...GameTuning, // numbers shared with the server: tuning.js
  worldSize: GameWorld.CONFIG.worldSize,
  terrainTileSegments: 24,  // even, for stitching the perimeter to the next grid
  terrainSteps: [0.5, 1, 2, 4, 8, 16, 32],

  starCount: 400,
  starRadius: 1550,
  starSize: 7.4,

  cycleDuration: 300,
  dayTimeStart: 0,    // 0=noon, 0.25=6pm, 0.5=midnight, 0.75=dawn

  playerStart: new THREE.Vector3(GameWorld.CONFIG.playerStart.x, 3, GameWorld.CONFIG.playerStart.z),
  harkonnenBase: new THREE.Vector3(380, 3, 380),
  playerCrouchMultiplier: 0.45,
  playerAcceleration: 42,
  playerAirControl: 0.18,
  playerDrag: 8,
  playerGravity: 50,
  playerFallGravityMultiplier: 1.5,
  playerJumpVelocity: 21,
  playerCollisionRadius: 0.8,
  playerCollisionHeight: 4.9,
  playerCrouchCollisionHeight: 3.6,
  playerLandSnapHeight: 0.95,
  playerGroundSnapEpsilon: 0.45,
  playerSpawnClearance: 4,
  playerStartPlatformRadius: 22,
  playerStartPlatformHeight: 18,
  playerTurnSpeed: 10,
  playerCoyoteTime: 0.12,
  playerJumpBuffer: 0.14,
  playerStandHeight: 0,
  sfxMasterVolume: 0.72,
  footstepMinSpeed: 1.45,
  footstepWalkInterval: 0.42,
  footstepRunInterval: 0.28,
  footstepCrouchInterval: 0.58,
  footstepSandCadenceMultiplier: 1.2,

  slopeSpeedAngleMax: 38,   // degrees — full speed penalty at this slope
  slopeSpeedMin: 0.55,      // min speed multiplier on steepest climbable slope
  slopeNoiseBoost: 0.35,    // extra noise added at max slope (sand only)

  noiseWalkMultiplier: 0.55,
  noiseRunMultiplier: 1.0,
  noiseCrouchMultiplier: 0.2,
  noiseAirborneMultiplier: 0.05,
  noiseRiseRate: 14,
  noiseDecayRate: 4.5,
  noiseImpulseDecayRate: 3.2,
  noiseJumpImpulseSand: 0.16,
  noiseJumpImpulseRock: 0.05,
  noiseLandImpulseSand: 0.46,
  noiseLandImpulseRock: 0.12,
  noiseHotspotMaxEvents: 24,

  spiceNodeCount: GameWorld.CONFIG.spiceNodeCount,
  spicePlumeSpawnCheckInterval: 60,
  spicePlumeSpawnChance: 0.35,
  spicePlumeMaxActive: 1,
  spicePlumeCooldown: 35,
  spicePlumeInitialChance: 1,
  spiceSmallDecayDuration: GameTuning.spiceDecayDuration,
  spicePlumeDecayDuration: GameTuning.spiceDecayDuration,
  spiceHarvestRadius: 8,
  spicePatchRadius: 12,
  spicePatchPocketRadius: 3.6,
  spicePatchSparkleCount: 54,
  spiceHarvestDuration: 4.5,
  spiceHarvestMoveCancelSpeed: 0.8,
  spiceCarrySpeedMultiplier: 0.88,
  spiceNodeMinSpacing: 95,
  spiceNodeMinSafeClearance: 46,
  spiceNodeMesaProximity: 140,  // only 1 small node allowed within this range of a mesa; plumes never
  spiceNodeEdgePadding: 70,
  portalTriggerRadius: 4.2,
  portalVisualRadius: 3.2,
  portalVisualHeight: 7.2,

  thumperDuration: 24,
  thumperPulseInterval: 0.9,
  thumperFullVolumeRadius: 10,
  thumperHearingRadius: 260, // matches how far a thumper draws the worm
  thumperAmbientStrength: 0.52,
  thumperPulseStrength: 1,
  thumperSignalDecayRate: 1.3,
  thumperDeployReach: 13,

  knifeRange: 5.2,
  knifeMaxVerticalOffset: 5.5,
  knifeArcDegrees: 74,
  knifeCloseArcDegrees: 96,
  knifeDuration: 0.34,
  knifeHitStart: 0.12,
  knifeHitEnd: 0.24,
  knifeCooldown: 0.48,
  knifeSwingNoiseImpulse: 0.08,
  knifeHitNoiseImpulse: 0.16,
  knifeThumperHitRadius: 1.8,
  trainingDummyHitRadius: 1.35,
  trainingDummyHeadRadius: 0.26,
  trainingDummyOffsetX: -14,
  trainingDummyOffsetZ: 7,
  dummyMaxHealth: 100,
  dummyRespawnDelay: 7.5,
  npcRespawnDelay: 7.5,
  npcSightRange: 36,
  npcAlertSeconds: 10,
  npcBackstabMultiplier: 3,

  critChance: 0.12,
  critMultiplier: 1.5,
  headshotMultiplier: 1.5,
  maulaCooldown: 0.72,
  maulaFireDuration: 0.42,
  maulaReloadDuration: 2.1,
  maulaProjectileLift: 0,
  maulaProjectileLifetime: 1.6,
  maulaProjectileRadius: 0.18,
  maulaFireNoiseImpulse: 0.16,
  maulaImpactNoiseImpulse: 0.22,
  holtzmanExplosionDuration: 11.0,
  lasgunImpactDamage: 34,
  lasgunFireDuration: 0.18,
  lasgunBeamDuration: 0.12,
  lasgunSpinUpDuration: 0.10,
  lasgunFovPunchAmount: 1.6,
  lasgunFovPunchDuration: 0.20,
  lasgunFireNoiseImpulse: 0.34,
  shieldTransitionSpeed: 8.5,
  shieldFlashDecay: 3.4,
  shieldPulseSpeed: 3.1,
  shieldRechargeSunFloor: 0.24,

  wormHotspotTrackSharpness: 4.6,
  wormRadioMessageDuration: 3.5,
  wormTargetTrackStrength: 5.6,
  wormShakeWarning: 0.34,
  wormShakeBreach: 1.35,
  wormRespawnDelayDuration: 2,
  wormDevourMessageDuration: 2.8,
  wormDevourCameraDistance: 67,
  wormDevourCameraHeight: 31,
  wormDevourCameraFocusHeight: 17,
  wormDevourRevealStart: 0.46,
  wormDevourRevealDistance: 120,
  wormDevourRevealHeight: 59,
  wormDevourRevealFocusHeight: 34,
  wormDevourCameraOrbitSpeed: 0.78,
  wormDevourCameraSharpness: 5.2,

  cameraFov: 70,
  cameraDistance: 9,
  cameraHeight: 5,
  crouchCameraHeight: 3.9,
  cameraFollowSharpness: 12,
  cameraPitchDown: -0.28,

  shadowEnabled: true,
  shadowMapSize: 2048,

};

// sky = zenith, fog = horizon haze (also the scene fog colour).
export const DAY_NIGHT_KEYS = [
  { t: 0.0,  name: "Day",    sky: 0x5b80a6, fog: 0xe2b078, hemiSky: 0x98887c, hemiGround: 0x542610, sunColor: 0xffdea8, sunIntensity: 3.65 },
  { t: 0.17, name: "Day",    sky: 0x6b6d85, fog: 0xe49f5e, hemiSky: 0xa08270, hemiGround: 0x50230e, sunColor: 0xffc278, sunIntensity: 3.15 },
  { t: 0.25, name: "Sunset", sky: 0x563e56, fog: 0xe67c3c, hemiSky: 0xb87450, hemiGround: 0x4a1d0c, sunColor: 0xff7e34, sunIntensity: 1.45 },
  { t: 0.34, name: "Night",  sky: 0x070711, fog: 0x0b0a12, hemiSky: 0x16213c, hemiGround: 0x080706, sunColor: 0x38486f, sunIntensity: 0.14 },
  { t: 0.5,  name: "Night",  sky: 0x020309, fog: 0x05060c, hemiSky: 0x0c1428, hemiGround: 0x050404, sunColor: 0x26345f, sunIntensity: 0.08 },
  { t: 0.66, name: "Night",  sky: 0x07050c, fog: 0x0a080e, hemiSky: 0x12182f, hemiGround: 0x070504, sunColor: 0x38456e, sunIntensity: 0.12 },
  { t: 0.75, name: "Dawn",   sky: 0x5a6484, fog: 0xe09056, hemiSky: 0xb88664, hemiGround: 0x522612, sunColor: 0xffb268, sunIntensity: 1.35 },
  { t: 0.83, name: "Day",    sky: 0x647d9a, fog: 0xe2a86c, hemiSky: 0x9c8878, hemiGround: 0x522510, sunColor: 0xffce8a, sunIntensity: 3.15 },
  { t: 1.0,  name: "Day",    sky: 0x5b80a6, fog: 0xe2b078, hemiSky: 0x98887c, hemiGround: 0x542610, sunColor: 0xffdea8, sunIntensity: 3.65 },
];

function isProbablyMobile() {
  if (typeof window !== "undefined" && typeof window.SPICE_MOBILE_DEVICE === "boolean") {
    return window.SPICE_MOBILE_DEVICE;
  }
  const hasTouch = typeof navigator !== "undefined" && navigator.maxTouchPoints > 0;
  const coarsePointer = typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(pointer: coarse)").matches;
  return hasTouch && coarsePointer;
}

function getDefaultOverlayCopy(isMobile) {
  if (typeof window !== "undefined" && window.SPICE_DEFAULT_OVERLAY) {
    return isMobile ? window.SPICE_DEFAULT_OVERLAY.mobile : window.SPICE_DEFAULT_OVERLAY.desktop;
  }
  return isMobile
    ? {
        body: "Harvest spice and bring it back to the bank.",
        hint: "Move: Left pad\nLook: Right side\nAttack: Attack button\nWeapons: 1–5 · 4 Rifle · 5 Rockets\nHarvest: Hold E on spice\nDeposit: Tap E at the bank\nNoise attracts the giant worm\nWarning: lasgun + shield risks atomic feedback",
        cta: "Tap to Play",
      }
    : {
        body: "Harvest glowing spice patches and bring the spice back to the bank.",
        hint: "Move: WASD\nAttack: Click\nWeapons: 1–5 · 4 Rifle · 5 Rockets\nThumper: Q · Shield: F\nJump: Space · Run: Shift\nClimb: jump onto rock · W/S up and down · Space leaps off\nHolster: H\n\nHarvest: Stand on a spice patch and hold E.\nDeposit: Return to the Spice Bank and press E.\n\nNoise attracts the giant worm.\nRunning, harvesting, shields, explosions, and some weapons make noise.\nIf the noise meter gets too high, the worm will attack.\n\nWarning: a lasgun hitting a shield can detonate at either end or both.",
        cta: "Click to Play",
      };
}

export const IS_MOBILE = isProbablyMobile();
export const DEFAULT_OVERLAY_COPY = getDefaultOverlayCopy(IS_MOBILE);
export const PAGE_PARAMS = new URLSearchParams(window.location.search);
// Missions and other test activities exist on the test site only, and only when asked for.
export const TEST_SITE = ["api.bananatriangles.com", "localhost", "127.0.0.1"].includes(window.location.hostname);
export const OPERATION = TEST_SITE && PAGE_PARAMS.has("mission") && PAGE_PARAMS.has("solo") && !PAGE_PARAMS.has("sandbox") && !PAGE_PARAMS.has("atlas")
  && !PAGE_PARAMS.has("ref") && !PAGE_PARAMS.has("chart") && !PAGE_PARAMS.has("caladan") && !PAGE_PARAMS.has("port");

export function randomRange(min, max, rand = Math.random) {
  return min + (rand() * (max - min));
}

