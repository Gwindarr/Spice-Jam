// Gameplay numbers used by both the server and the page. Change a value here and solo play,
// online play and the server's checks all follow. Page-only numbers (camera, visuals, solo
// tools) are in client/config.js; the map's size and layout are in world.js.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GameTuning = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const thopterScale = 2.5;
  return Object.freeze({
    // Moving
    playerSpeed: 16.5,
    playerRunMultiplier: 1.65,
    playerMaxHealth: 100,
    safeFallSpeed: 42,          // landing slower than this is free (a drop of about 12 units)
    fallDamagePerSpeed: 1.72,   // 100 damage at speed 100 (a drop of about 67 units)
    fallSandCushion: 0.6,

    // Noise and the trail it leaves for the worm
    noiseRockMultiplier: 0.32,
    noiseSignThreshold: 0.28,
    noiseSignExposureCurve: 2.1,
    noiseSignRiseRate: 0.28,
    noiseSignDecayRate: 0.09,
    noiseSignRockDecayRate: 0.28,

    // Spice
    spiceMaxCarry: 10,
    spiceTutorialNodeId: 0,
    spiceTutorialYieldMin: 1,
    spiceTutorialYieldMax: 3,
    spiceSmallYieldMin: 6,
    spiceSmallYieldMax: 9,
    spicePlumeYieldMin: 16,
    spicePlumeYieldMax: 20,
    spiceDecayDuration: 45,     // seconds after the first harvest before a patch runs out
    spiceRespawnDuration: 32,
    spiceHarvestNoiseBonus: 0.72,
    spiceCarryNoiseBonus: 0.1,
    spiceDepositRadius: 7.5,

    // Weapons
    knifeDamage: 25,
    rifleCapacity: 32,
    knifeShieldedDamage: 15,
    knifePierceChance: 1 / 3,
    shieldedKnifeDamage(random = Math.random) {
      return random() < this.knifePierceChance ? this.knifeShieldedDamage : 0;
    },
    maulaImpactDamage: 20,
    maulaPoisonDamagePerSecond: 4,
    maulaPoisonDuration: 6,
    maulaMaxDarts: 4,
    maulaProjectileSpeed: 55,
    maulaProjectileGravity: 3.5,
    lasgunDPS: 90,
    lasgunDrainRate: 0.24,
    lasgunRechargeRate: 0.10,
    lasgunRange: 500,

    // Holtzman shield, and the blast when a lasgun hits one
    shieldDrainRate: 0.16,
    shieldRechargeRate: 0.055,
    shieldMinActivateCharge: 0.08,
    shieldNoiseBonusSand: 0.62,
    shieldNoiseBonusRock: 0.18,
    shieldSignFloorSand: 0.58,
    shieldHotspotBonus: 0.34,
    holtzmanLockMs: 800,
    // Percentages per new contact. Gunner and both add up to the HUD backfire risk.
    holtzmanOdds: { none: 40, shield: 30, gunner: 15, both: 15 },
    holtzmanExplosionLethalRadius: 35,
    holtzmanExplosionDamageRadius: 70,
    holtzmanExplosionDamage: 80,

    // Worm: hunting
    thumperDuration: 24,
    thumperAmbientStrength: 0.52,
    thumperPulseStrength: 1,
    wormNoisePressureSpawnThreshold: 0.68,
    wormNoisePressureRise: 0.38,
    wormNoisePressureDecay: 0.14,
    wormHotspotMinIntensity: 0.18,
    wormSpawnMinDistance: 300,
    wormSpawnMaxDistance: 500,
    wormInboundSpeed: 48,
    wormThumperApproachSpeed: 32,
    wormHuntingSpeed: 58,
    wormRetreatSlowSeconds: 10,
    wormRetreatMinSeconds: 5,
    wormRetreatMaxSeconds: 18,
    wormRetreatClearDistance: 420,
    wormRetreatSpeed: 38,
    wormSteering: 3.4,
    wormRetreatSteering: 2.2,
    wormAttackTriggerDistance: 36,
    wormOffMapTravelDistance: 1900,
    // Worm: warning and breach
    wormAttackMinSign: 0.32,
    wormWarningSignFloor: 0.72,
    wormWarningDuration: 2.8,
    wormBreachDuration: 4.0,
    wormStrikeDelay: 0.35,
    wormStrikeWindow: 0.65,
    wormDevourDuration: 3.2,
    wormRespawnDelayDuration: 5, // countdown after the victim has been swallowed
    wormCooldownDuration: 14,
    wormKillRadius: 36,
    wormMawRadius: 21,          // the mouth itself stays deadly for the whole breach
    wormWarningRadius: 54,
    wormLeadDistance: 18,
    wormHotspotTrackSharpness: 4.6,
    wormTargetLockProgress: 0.45, // after this share of the warning the circle stops moving
    // Worm: lunging at a runner. The circle runs ahead of them until just before it comes up.
    wormChaseMinSpeed: 8,         // a target moving at least this fast can be lunged at
    wormChaseChance: 0.7,         // share of attacks on a runner that are lunges
    wormChaseLockProgress: 0.85,  // a lunge keeps tracking for this share of the warning
    wormChaseTrack: 7,            // how tightly the circle follows the aim point
    wormChaseLeadExtra: 0.3,      // extra seconds of lead beyond the time left to the strike
    wormChaseLeadMax: 45,
    // Collapsing sand, in world units and units per second at the center.
    wormPullRadius: 90,
    wormPullWarningStrength: 46,
    wormPullBreachStrength: 54,
    // Worm: riding
    wormMountRange: 60,
    wormMountBodyRange: 56,
    // Worm: body (about 150 m long and 21 m across at three units to the metre)
    wormBodyRadius: 31.5,
    wormBodySpacing: 22.8,      // length of one body segment; 20 of them on a desktop
    wormSeatMax: 433,           // a rider sits where they climbed on, anywhere back to the tail
    wormRiderHeight: 21,        // how far above the sand the server holds a rider
    wormDismountSide: 40,       // a rider who gets off is set down this far to the side
    wormRideSpeed: 62,
    wormRideSlow: 0.45,         // S: share of ride speed
    wormRideFast: 1.25,         // W
    wormRideSpur: 1.6,          // Shift
    // Worm energy, counted in seconds of travel at cruise. A ride ends when it runs out.
    wormEnergyFull: 90,         // what a worm has when it is mounted
    wormEnergyMax: 150,         // the most it can hold after feeding
    wormEnergySpurDrain: 2,     // Shift burns energy this many times as fast
    wormEnergySmall: 20,        // gained from eating a small spice patch
    wormEnergyPlume: 45,        // gained from eating a plume
    wormEatRadius: 34,          // head to patch centre: the patch is eaten and gone
    wormTireSeconds: 12,        // with less than this left the worm slows
    wormTireSlow: 0.5,          // share of its speed just before it dives
    // Several worms (the server's WORMS setting). Each wild worm keeps to its own range.
    wormSizeMin: 0.85,          // smallest and largest worm, as a share of the standard worm;
    wormSizeMax: 1.2,           // the first worm is always exactly 1
    wormTurnSizePower: 1.5,     // turn rate = size ^ -this: a small worm turns tighter than a big one
    wormTerritoryOverlap: 150, // metres on either side where a neighbor can hear sustained noise
    wormKeepApart: 150,         // a wild worm breaks off when another worm's body is this close
    wormAvoidDistance: 260,     // a ridden worm starts to shy from a head-on meeting at this range
    wormHeadonVeer: 0.5,        // radians it has turned aside by the last moment; the driver can steer against it
    wormParallelAngle: 35,      // headings within this many degrees count as running alongside
    wormParallelReach: 120,     // and bodies within this gap: tolerated, nothing happens
    wormHeadonAngle: 140,       // headings at least this far apart with the heads meeting: a head-on
    wormGlanceStun: 1.5,        // seconds without steering after a glancing touch
    wormHeadonStun: 4,          // seconds without steering after a head-on
    wormHeadonRecoil: 45,       // units each worm is thrown back by a head-on
    wormHeadonSpeedKeep: 0.2,   // share of its speed a worm keeps after a head-on
    wormHeadonEnergyLoss: 20,   // seconds of energy a ridden worm loses in a head-on
    wormContactSizePower: 2,    // (other size / own size) ^ this scales the four above: the smaller worm suffers more
    wormJoltCooldown: 2.5,      // seconds before the same two worms can jolt each other again
    // Raptor Scout
    raptorMaxElevation: 450,    // world height, with room to clear the Shield Wall from the lowlands
    raptorHealth: 180,
    thopterScale,            // convert model coordinates to world metres
    // A craft that blows up hurts whatever is next to it.
    wreckBlastInner: 10,          // full damage inside this distance of the wreck
    wreckBlastRadius: 36,         // no damage beyond this
    wreckBlastFoot: 90,           // most it does to someone on foot
    wreckBlastHull: 60,           // most it does to another craft
    // A badly damaged craft burns: it flies poorly and loses hull until it is destroyed.
    raptorFireBelow: 0.3,         // share of full hull below which the craft is on fire
    raptorFireDamage: 0.01,       // share of full hull lost each second: about 30 seconds from the first flames
    raptorFireSpeed: 0.55,        // share of top speed a burning craft keeps
    raptorFireResponse: 0.45,     // share of turning, acceleration and climb it keeps
    // A burning craft has no powered lift. It stays up on forward speed alone.
    raptorFireLiftSpeed: 40,      // forward speed at which it glides best
    raptorFireStallSink: 16,      // how fast it falls with no forward speed
    raptorFireGlideSink: 2.5,     // how fast it still sinks at its best glide
    raptorFireDiveGain: 30,       // speed gained each second in a vertical dive, lost in a climb
    raptorFireDrag: 0.35,         // how quickly speed above what the engines give bleeds away
    raptorCliffSlope: 0.55,       // ground steeper than this (upward share of its normal) stops a craft like rock
    raptorRespawnSeconds: 30,     // a destroyed craft is back on its pad after this long
    shieldImpulseFraction: 0.1, // fraction of rocket momentum transmitted through a raised field
    missileImpulse: 54000,       // effective N·s on a direct hit, scales with splash damage
    missileRecovery: 2.6,        // per second, speed halves in ~0.27 seconds
    raptorCrashSafeSpeed: 30,     // hitting rock slower than this does nothing
    raptorCrashDamagePerSpeed: 2.4, // cruise speed head-on costs about a third; jet speed destroys it
    raptorRamRange: 9,            // two craft this close, with one of them flying, destroy each other
    raptorRamHeight: 6,
    raptorSkidOffset: 1.58 * thopterScale, // height of the model origin above its skids
    pilotStepOut: 8.5,          // distance to the clear side of a parked craft
    raptorFootGripSpeed: 12,     // maximum horizontal speed transferred to loose footing
    raptorHullHalfWidth: 5.5,
    raptorHullHalfLength: 11.5,
    raptorHullHeight: 7.5,
    lighterHullHalfWidth: 7.2,   // the Guild Lighter's footprint, for footing checks
    lighterHullHalfLength: 15.5,
    raptorWormReach: 90,          // a craft lower than this over sand is within the worm's reach
    // Its nose guns: darts that take time to arrive
    raptorGunRate: 8,             // darts a second
    raptorGunSpeed: 420,
    raptorGunRange: 420,
    raptorGunHullDamage: 18,      // ten rounds against a Raptor, eight against a Dragonfly
    raptorGunFootDamage: 15,      // against someone on foot; a shield stops the darts
    raptorGunHeat: 0.025,         // per dart: about five seconds until they jam
    raptorGunCoolDelay: 0.35,
    raptorGunCoolRate: 0.4,       // per second
    raptorGunReadyHeat: 0.3,      // jammed guns fire again once this cool
    raptorGunYaw: 0.3,            // how far the guns turn from the nose, in radians
    raptorGunUp: 0.6,
    raptorGunDown: 1.1,
    raptorGunForward: 10,         // where the muzzles are on the craft
    raptorGunHeight: 1.6,
    // Darts hitting sand draw the worm to where they land, more the longer the fire keeps up
    raptorGunNoise: 0.05,         // added by each dart
    raptorGunNoiseSpread: 60,     // darts landing this close together count as one noise
    raptorGunNoiseRadius: 300,
    raptorGunNoiseSeconds: 5,
    raptorGunOwnNoise: 0.35,      // and firing makes the craft itself louder, when it is low over sand
    // The thumper under its hull
    raptorThumperGravity: 45,
    raptorThumperScatter: 0.2,    // misses its mark by up to this share of the height it fell
    raptorRearmRange: 26,         // home pad radius for ammunition, fuel and cargo delivery
  });
});
