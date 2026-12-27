// Tunable numbers and page settings. Imports no game module, so anything may import it.
import * as THREE from "three";

export const MOON_RENDER_LAYER = 1;

export const CONFIG = {
  worldSize: GameWorld.CONFIG.worldSize,
  terrainTileSize: 250,
  terrainTileSegments: 50,
  terrainViewTiles: 3,   // tiles kept around the camera in each direction

  starCount: 400,
  starRadius: 500,
  starSize: 2.4,

  cycleDuration: 300,
  dayTimeStart: 0,    // 0=noon, 0.25=6pm, 0.5=midnight, 0.75=dawn

  playerStart: new THREE.Vector3(GameWorld.CONFIG.playerStart.x, 3, GameWorld.CONFIG.playerStart.z),
  harkonnenBase: new THREE.Vector3(380, 3, 380),
  playerSpeed: 16.5,
  playerRunMultiplier: 1.65,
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
  crouchScale: 0.68,
  crouchTransitionSpeed: 14,
  sfxMasterVolume: 0.72,
  footstepMinSpeed: 1.45,
  footstepWalkInterval: 0.42,
  footstepRunInterval: 0.28,
  footstepCrouchInterval: 0.58,
  footstepSandVolumeMultiplier: 0.56,
  footstepSandCadenceMultiplier: 1.2,
  footstepSandPitchMin: 0.86,
  footstepSandPitchMax: 0.95,

  slopeSpeedAngleMax: 38,   // degrees — full speed penalty at this slope
  slopeSpeedMin: 0.55,      // min speed multiplier on steepest climbable slope
  slopeNoiseBoost: 0.35,    // extra noise added at max slope (sand only)

  noiseWalkMultiplier: 0.55,
  noiseRunMultiplier: 1.0,
  noiseCrouchMultiplier: 0.2,
  noiseAirborneMultiplier: 0.05,
  noiseRockMultiplier: 0.32,
  noiseRiseRate: 14,
  noiseDecayRate: 4.5,
  noiseImpulseDecayRate: 3.2,
  noiseJumpImpulseSand: 0.16,
  noiseJumpImpulseRock: 0.05,
  noiseLandImpulseSand: 0.46,
  noiseLandImpulseRock: 0.12,
  noiseSignThreshold: 0.28,
  noiseSignExposureCurve: 2.1,
  noiseSignRiseRate: 0.28,
  noiseSignDecayRate: 0.09,
  noiseSignRockDecayRate: 0.28,
  noiseHotspotMaxEvents: 24,

  spiceNodeCount: GameWorld.CONFIG.spiceNodeCount,
  spiceMaxCarry: 10,
  spiceTutorialNodeId: 0,
  spiceTutorialYieldMin: 1,
  spiceTutorialYieldMax: 3,
  spiceSmallYieldMin: 6,
  spiceSmallYieldMax: 9,
  spicePlumeYieldMin: 16,
  spicePlumeYieldMax: 20,
  spicePlumeSpawnCheckInterval: 60,
  spicePlumeSpawnChance: 0.35,
  spicePlumeMaxActive: 1,
  spicePlumeCooldown: 35,
  spicePlumeInitialChance: 1,
  spiceSmallDecayDuration: 45,
  spicePlumeDecayDuration: 45,
  spiceHarvestRadius: 8,
  spicePatchRadius: 12,
  spicePatchPocketRadius: 3.6,
  spicePatchSparkleCount: 54,
  spiceHarvestDuration: 4.5,
  spiceHarvestNoiseBonus: 0.72,
  spiceHarvestMoveCancelSpeed: 0.8,
  spiceRespawnDuration: 32,
  spiceCarrySpeedMultiplier: 0.88,
  spiceCarryNoiseBonus: 0.1,
  spiceNodeMinSpacing: 95,
  spiceNodeMinSafeClearance: 46,
  spiceNodeMesaProximity: 140,  // only 1 small node allowed within this range of a mesa; plumes never
  spiceNodeEdgePadding: 70,
  portalTriggerRadius: 4.2,
  portalVisualRadius: 3.2,
  portalVisualHeight: 7.2,

  thumperDuration: 24,
  thumperPulseInterval: 0.9,
  thumperAmbientStrength: 0.52,
  thumperPulseStrength: 1,
  thumperSignalDecayRate: 1.3,
  thumperDeployReach: 13,

  knifeRange: 5.2,
  knifeArcDegrees: 74,
  knifeDuration: 0.34,
  knifeHitStart: 0.12,
  knifeHitEnd: 0.24,
  knifeCooldown: 0.48,
  knifeSwingNoiseImpulse: 0.08,
  knifeHitNoiseImpulse: 0.16,
  knifeDamage: 25,
  knifeThumperHitRadius: 1.8,
  trainingDummyHitRadius: 1.35,
  trainingDummyHeadRadius: 0.26,
  trainingDummyOffsetX: -14,
  trainingDummyOffsetZ: 7,
  dummyMaxHealth: 100,
  dummyRespawnDelay: 7.5,
  npcRespawnDelay: 7.5,
  playerMaxHealth: 100,

  critChance: 0.12,
  critMultiplier: 1.5,
  headshotMultiplier: 1.5,
  maulaImpactDamage: 20,
  maulaPoisonDamagePerSecond: 4,
  maulaPoisonDuration: 6,
  maulaMaxDarts: 4,
  maulaCooldown: 0.72,
  maulaFireDuration: 0.42,
  maulaReloadDuration: 2.1,
  maulaProjectileSpeed: 55,
  maulaProjectileGravity: 3.5,
  maulaProjectileLift: 0,
  maulaProjectileLifetime: 1.6,
  maulaProjectileRadius: 0.18,
  maulaFireNoiseImpulse: 0.16,
  maulaImpactNoiseImpulse: 0.22,
  holtzmanWarningTime: 0.22,
  holtzmanExplosionDuration: 6.0,
  holtzmanExplosionLethalRadius: 35,
  holtzmanExplosionDamageRadius: 70,
  holtzmanExplosionDamage: 80,
  lasgunDPS: 90,
  lasgunDrainRate: 0.24,
  lasgunRechargeRate: 0.10,
  lasgunImpactDamage: 34,
  lasgunFireDuration: 0.18,
  lasgunBeamDuration: 0.12,
  lasgunSpinUpDuration: 0.10,
  lasgunFovPunchAmount: 1.6,
  lasgunFovPunchDuration: 0.20,
  lasgunRange: 500,
  lasgunFireNoiseImpulse: 0.34,
  shieldTransitionSpeed: 8.5,
  shieldFlashDecay: 3.4,
  shieldPulseSpeed: 3.1,
  shieldDrainRate: 0.16,
  shieldRechargeRate: 0.055,
  shieldRechargeSunFloor: 0.24,
  shieldMinActivateCharge: 0.08,
  shieldNoiseBonusSand: 0.62,
  shieldNoiseBonusRock: 0.18,
  shieldSignFloorSand: 0.58,
  shieldHotspotBonus: 0.34,

  wormNoisePressureSpawnThreshold: 0.68,
  wormNoisePressureRise: 0.38,
  wormNoisePressureDecay: 0.14,
  wormHotspotMinIntensity: 0.18,
  wormSpawnMinDistance: 300,
  wormSpawnMaxDistance: 500,
  wormInboundSpeed: 48,
  wormHuntingSpeed: 58,
  wormRetreatSpeed: 38,
  wormSteering: 3.4,
  wormRetreatSteering: 2.2,
  wormAttackTriggerDistance: 36,
  wormOffMapTravelDistance: 1900,
  wormHotspotTrackSharpness: 4.6,
  wormRadioMessageDuration: 3.5,
  wormAttackMinSign: 0.32,
  wormWarningSignFloor: 0.72,
  wormWarningDuration: 2.8,
  wormBreachDuration: 4.0,
  wormStrikeDelay: 0.35,
  wormStrikeWindow: 0.65,
  wormCooldownDuration: 14,
  wormKillRadius: 28,
  wormMawRadius: 15,
  wormWarningRadius: 42,
  wormLeadDistance: 18,
  wormTargetTrackStrength: 5.6,
  wormTargetLockProgress: 0.45,
  wormPullRadius: 18.5,
  wormPullWarningStrength: 10,
  wormPullBreachStrength: 22,
  wormShakeWarning: 0.34,
  wormShakeBreach: 1.35,
  wormDevourDuration: 3.2,
  wormRespawnDelayDuration: 2,
  wormDevourMessageDuration: 2.8,
  wormDevourCameraDistance: 48,
  wormDevourCameraHeight: 22,
  wormDevourCameraFocusHeight: 12,
  wormDevourRevealStart: 0.46,
  wormDevourRevealDistance: 86,
  wormDevourRevealHeight: 42,
  wormDevourRevealFocusHeight: 24,
  wormDevourCameraOrbitSpeed: 0.78,
  wormDevourCameraSharpness: 5.2,

  cameraDistance: 9,
  crouchCameraDistance: 7,
  cameraHeight: 5,
  crouchCameraHeight: 3.9,
  cameraFollowSharpness: 12,
  cameraPitchDown: -0.28,

  shadowEnabled: true,
  shadowMapSize: 2048,

};

// sky = zenith, fog = horizon haze (also the scene fog colour).
export const DAY_NIGHT_KEYS = [
  { t: 0.0,  name: "Day",    sky: 0x6f9fc4, fog: 0xead6b4, hemiSky: 0xbcd0e2, hemiGround: 0xc9965a, sunColor: 0xffe9c4, sunIntensity: 1.7 },
  { t: 0.17, name: "Day",    sky: 0x7d9bb4, fog: 0xecca9c, hemiSky: 0xc8cfd8, hemiGround: 0xc78e52, sunColor: 0xffdca4, sunIntensity: 1.5 },
  { t: 0.25, name: "Sunset", sky: 0x7a5f78, fog: 0xf0934e, hemiSky: 0xe0a070, hemiGround: 0xa85e2c, sunColor: 0xff9a4a, sunIntensity: 0.88 },
  { t: 0.34, name: "Night",  sky: 0x070711, fog: 0x0b0a12, hemiSky: 0x16213c, hemiGround: 0x080706, sunColor: 0x38486f, sunIntensity: 0.14 },
  { t: 0.5,  name: "Night",  sky: 0x020309, fog: 0x05060c, hemiSky: 0x0c1428, hemiGround: 0x050404, sunColor: 0x26345f, sunIntensity: 0.08 },
  { t: 0.66, name: "Night",  sky: 0x07050c, fog: 0x0a080e, hemiSky: 0x12182f, hemiGround: 0x070504, sunColor: 0x38456e, sunIntensity: 0.12 },
  { t: 0.75, name: "Dawn",   sky: 0x6f7896, fog: 0xeba56a, hemiSky: 0xf0c090, hemiGround: 0xa8703c, sunColor: 0xffc890, sunIntensity: 0.72 },
  { t: 0.83, name: "Day",    sky: 0x7d9db8, fog: 0xeccfa4, hemiSky: 0xc8d0d8, hemiGround: 0xc78e52, sunColor: 0xffe0ac, sunIntensity: 1.45 },
  { t: 1.0,  name: "Day",    sky: 0x6f9fc4, fog: 0xead6b4, hemiSky: 0xbcd0e2, hemiGround: 0xc9965a, sunColor: 0xffe9c4, sunIntensity: 1.7 },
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
        hint: "Move: Left pad\nLook: Right side\nAttack: Attack button\nWeapons: 1–3\nHarvest: Hold E on spice\nDeposit: Tap E at the bank\nNoise attracts the giant worm\nWarning: lasgun + shield = huge explosion",
        cta: "Tap to Play",
      }
    : {
        body: "Harvest glowing spice patches and bring the spice back to the bank.",
        hint: "Move: WASD\nAttack: Click\nWeapons: 1–3\nThumper: Q · Shield: F\nJump: Space · Run: Shift\nClimb: jump onto rock · W/S up and down · Space leaps off\nHolster: H\n\nHarvest: Stand on a spice patch and hold E.\nDeposit: Return to the Spice Bank and press E.\n\nNoise attracts the giant worm.\nRunning, harvesting, shields, explosions, and some weapons make noise.\nIf the noise meter gets too high, the worm will attack.\n\nWarning: shooting a shield with the lasgun causes a huge explosion.",
        cta: "Click to Play",
      };
}

export const IS_MOBILE = isProbablyMobile();
export const DEFAULT_OVERLAY_COPY = getDefaultOverlayCopy(IS_MOBILE);
export const PAGE_PARAMS = new URLSearchParams(window.location.search);

export function randomRange(min, max, rand = Math.random) {
  return min + (rand() * (max - min));
}

