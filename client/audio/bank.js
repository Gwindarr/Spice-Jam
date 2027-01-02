// Sound effects and footsteps.
import * as THREE from "three";
import { CONFIG, randomRange } from "../config.js";
import { footstepSurface } from "../world/arrakis/terrain.js";
import { createFootstep } from "./footsteps.js";
import { createLauncherCue } from "./launcher-cue.js";
import { createLasgunHum } from "./lasgun-hum.js";
import { createHoltzmanBlast } from "../weapons/shield.js";
import { state } from "../state.js";
import { createPatrolEngine } from "./patrol-engine.js";
import { createWormHiss } from "./worm-sound.js";

let audioState, controls, player, sfx;

export function enableAudio() {
  audioState.enabled = true;
}

function createAudioEffect(sources, options = {}) {
  const {
    volume = 1,
    poolSize = 2,
    playbackRateMin = 1,
    playbackRateMax = 1,
    loop = false,
  } = options;
  const sourceList = Array.isArray(sources) ? sources : [sources];

  if (loop) {
    const audio = new Audio(sourceList[0]);
    audio.preload = "auto";
    audio.loop = true;
    return {
      setLevel(level = 0) {
        if (!audioState.enabled || level <= 0.01) {
          audio.pause();
          audio.currentTime = 0;
          return;
        }
        audio.volume = THREE.MathUtils.clamp(volume * level * CONFIG.sfxMasterVolume, 0, 1);
        if (audio.paused) {
          const playPromise = audio.play();
          if (playPromise && playPromise.catch) playPromise.catch(() => {});
        }
      },
      stop() {
        audio.pause();
        audio.currentTime = 0;
      },
    };
  }

  const pool = [];
  for (const source of sourceList) {
    for (let i = 0; i < poolSize; i += 1) {
      const audio = new Audio(source);
      audio.preload = "auto";
      // Short transients need pitch variation without the browser stretching the sample.
      if (options.varyPitch) audio.preservesPitch = false;
      pool.push(audio);
    }
  }
  let cursor = 0;

  return {
    play({ volumeMultiplier = 1, playbackRate } = {}) {
      if (!audioState.enabled || pool.length === 0) return null;
      const audio = pool[cursor % pool.length];
      cursor += 1;
      audio.pause();
      audio.currentTime = 0;
      audio.volume = THREE.MathUtils.clamp(volume * volumeMultiplier * CONFIG.sfxMasterVolume, 0, 1);
      audio.playbackRate = playbackRate ?? randomRange(playbackRateMin, playbackRateMax);
      const playPromise = audio.play();
      if (playPromise && playPromise.catch) playPromise.catch(() => {});
      return audio;
    },
    stop() {
      for (const audio of pool) {
        audio.pause();
        audio.currentTime = 0;
      }
    },
  };
}

export function createSfxBank(dependencies) {
  ({ audioState, controls, player } = dependencies);
  sfx = {
    sandStep: createFootstep({
      urls: [1, 2, 3, 4, 5].map(n => `assets/audio/custom/sand-step-${n}.wav`),
      volume: 0.1 * CONFIG.sfxMasterVolume,
      softenSand: true,
      isEnabled: () => audioState.enabled,
    }),
    rockStep: createFootstep({
      urls: [1, 2, 3, 4, 5, 6, 7].map(n => `assets/audio/custom/rock-step-${n}.wav`),
      volume: 0.36 * CONFIG.sfxMasterVolume,
      isEnabled: () => audioState.enabled,
    }),
    knifeDraw: createAudioEffect("assets/audio/kenney/weapons/drawKnife1.ogg", { volume: 0.34, poolSize: 2 }),
    knifeSwing: createAudioEffect("assets/audio/custom/knife-swing.wav", { volume: 0.42, poolSize: 3, varyPitch: true, playbackRateMin: 0.98, playbackRateMax: 1.09 }),
    hitSoft: createAudioEffect([
      "assets/audio/kenney/weapons/impactPunch_medium_000.ogg",
      "assets/audio/kenney/weapons/impactPunch_medium_001.ogg",
    ], { volume: 0.42, poolSize: 2, playbackRateMin: 0.94, playbackRateMax: 1.06 }),
    maulaFire: createAudioEffect("assets/audio/custom/maula-fire.wav", { volume: 0.7, poolSize: 3, varyPitch: true, playbackRateMin: 0.97, playbackRateMax: 1.03 }),
    maulaKick: createAudioEffect("assets/audio/kenney/weapons/impactPunch_medium_000.ogg", { volume: 0.38, poolSize: 2, playbackRateMin: 0.52, playbackRateMax: 0.64 }),
    maulaReload: createAudioEffect("assets/audio/custom/maula-rack.wav", { volume: 0.46, poolSize: 2, varyPitch: true, playbackRateMin: 0.95, playbackRateMax: 1.03 }),
    maulaReady: createAudioEffect("assets/audio/custom/maula-ready.wav", { volume: 0.30, poolSize: 1, varyPitch: true, playbackRateMin: 1.1, playbackRateMax: 1.2 }),
    maulaImpact: createAudioEffect([
      "assets/audio/kenney/weapons/footstep_concrete_000.ogg",
      "assets/audio/kenney/weapons/footstep_concrete_001.ogg",
      "assets/audio/kenney/weapons/footstep_concrete_002.ogg",
    ], { volume: 0.28, poolSize: 3, playbackRateMin: 1.4, playbackRateMax: 1.8 }),
    // The 112 ms report and 77 ms impact decay within one 125 ms firing interval.
    raptorGun: createAudioEffect("assets/audio/raptor/cannon.wav", { volume: 0.77, poolSize: 4, varyPitch: true, playbackRateMin: 0.925, playbackRateMax: 0.995 }),
    rifleFire: createAudioEffect("assets/audio/custom/rifle-fire.wav", { volume: 0.68, poolSize: 4, varyPitch: true, playbackRateMin: 0.96, playbackRateMax: 1.04 }),
    patrolEngine: createPatrolEngine(() => audioState.enabled, .65 * CONFIG.sfxMasterVolume),
    launcherCue: createLauncherCue(audioState),
    lanceFire: createAudioEffect("assets/audio/custom/lance-fire.wav", { volume: .77, poolSize: 3, varyPitch: true, playbackRateMin: .98, playbackRateMax: 1.03 }),
    hammerFire: createAudioEffect("assets/audio/custom/hammer-fire.wav", { volume: .65, poolSize: 3, varyPitch: true, playbackRateMin: .97, playbackRateMax: 1.02 }),
    rocketImpact: createAudioEffect("assets/audio/custom/rocket-impact.wav", { volume: .81, poolSize: 3, varyPitch: true, playbackRateMin: .95, playbackRateMax: 1.04 }),
    rocket: createAudioEffect("assets/audio/custom/rocket-launch.wav", { volume: 0.8, poolSize: 3, varyPitch: true, playbackRateMin: 0.89, playbackRateMax: 0.98 }),
    rocketBurst: createAudioEffect("assets/audio/raptor/detonation.mp3", { volume: 0.58, poolSize: 3, varyPitch: true, playbackRateMin: 1.42, playbackRateMax: 1.6 }),
    armorHit: createAudioEffect("assets/audio/raptor/armor.wav", { volume: 0.70, poolSize: 4, varyPitch: true, playbackRateMin: 0.87, playbackRateMax: 1.00 }),
    craftBlast: createAudioEffect("assets/audio/raptor/detonation.mp3", { volume: 1, poolSize: 3, varyPitch: true, playbackRateMin: 0.93, playbackRateMax: 1.03 }),
    lasgunFire: createAudioEffect("assets/audio/kenney/weapons/laserLarge_002.ogg", { volume: 0.39, poolSize: 3, varyPitch: true, playbackRateMin: 0.9, playbackRateMax: 1.02 }),
    lasgunHum: createLasgunHum(audioState),
    holtzmanBlast: createHoltzmanBlast(),
    shieldToggle: createAudioEffect("assets/audio/kenney/shield/forceField_003.ogg", { volume: 0.34, poolSize: 2, playbackRateMin: 0.82, playbackRateMax: 1.04 }),
    shieldHum: createAudioEffect("assets/audio/kenney/shield/forceField_001.ogg", { volume: 0.26, loop: true }),
    thumperPulse: createAudioEffect("assets/audio/custom/thumper.wav", { volume: 0.6, poolSize: 2 }),
    wormHiss: createWormHiss({
      url: "assets/audio/custom/worm-hiss.mp3",
      volume: 0.9 * CONFIG.sfxMasterVolume,
      isEnabled: () => audioState.enabled,
    }),
    wormWarning: createAudioEffect("assets/audio/kenney/worm/spaceEngineLow_001.ogg", { volume: 0.32, poolSize: 1, playbackRateMin: 0.9, playbackRateMax: 0.96 }),
    wormBreach: createAudioEffect("assets/audio/custom/worm-breach.mp3", { volume: 0.8, poolSize: 1 }),
    wormDevour: createAudioEffect("assets/audio/kenney/worm/explosionCrunch_001.ogg", { volume: 0.58, poolSize: 1, playbackRateMin: 0.82, playbackRateMax: 0.92 }),
    spiceBlow: createAudioEffect("assets/audio/kenney/worm/lowFrequency_explosion_000.ogg", { volume: 0.85, poolSize: 1, playbackRateMin: 0.42, playbackRateMax: 0.55 }),
  };
  return sfx;
}

export function playSurfaceFootstep(surfaceType, volumeMultiplier = 1, playbackRate = 1) {
  const effect = surfaceType === "rock" ? sfx.rockStep : sfx.sandStep;
  effect.play({ volumeMultiplier, playbackRate });
}

export function updateFootstepAudio(delta, horizSpeed, crouchActive, runActive) {
  if (
    !audioState.enabled ||
    state.paused ||
    !controls.isLocked ||
    !player.userData.grounded || player.userData.rollPhase ||
    state.surfaceType === "water" ||
    state.wormPhase !== "idle" ||
    horizSpeed < CONFIG.footstepMinSpeed
  ) {
    audioState.footstepTimer = 0;
    return;
  }

  const baseInterval = crouchActive
    ? CONFIG.footstepCrouchInterval
    : runActive
      ? CONFIG.footstepRunInterval
      : CONFIG.footstepWalkInterval;
  const speedRatio = THREE.MathUtils.clamp(
    horizSpeed / (CONFIG.playerSpeed * CONFIG.playerRunMultiplier),
    0,
    1
  );

  audioState.footstepTimer = Math.max(0, audioState.footstepTimer - delta);
  if (audioState.footstepTimer > 0) return;

  const surfaceType = footstepSurface(player.position, state.surfaceType);
  const cadenceMultiplier = surfaceType === "sand"
    ? CONFIG.footstepSandCadenceMultiplier
    : 1;
  playSurfaceFootstep(
    surfaceType,
    THREE.MathUtils.lerp(0.62, 1.02, speedRatio),
    randomRange(0.94, 1.05)
  );
  audioState.footstepTimer = THREE.MathUtils.lerp(baseInterval * 1.12, baseInterval * 0.72, speedRatio)
    * cadenceMultiplier;
}
