// Holtzman shield and the explosion when a lasgun hits one.
import * as THREE from "three";
import { CONFIG } from "./config.js";
import {
  MAX_SUN_INTENSITY, audioState, flight, holtzmanExplosion, player, scene, sfx, shieldedDummies, sun,
} from "./main.js";
import { getAllTrainingDummies } from "./maula.js";
import { emitNoiseHotspot, emitNoiseImpulse } from "./noise.js";
import { npcs } from "./npcs.js";
import { respawnAtBase } from "./spawn.js";
import { glider, mp, state, ui } from "./state.js";
import { hitTarget, killHazardTarget } from "./targets.js";
import { getSurfaceType, isInsideStartMesaSafeZone } from "./terrain.js";
import { broadcastWormRadio } from "./worm.js";

export function isShieldOperational() {
  return state.shieldActive
    && state.shieldCharge > 0.001
    && state.wormPhase === "idle";
}

function getShieldRechargeFactor() {
  const daylight = THREE.MathUtils.clamp(
    (sun.intensity - CONFIG.shieldRechargeSunFloor)
      / Math.max(0.001, MAX_SUN_INTENSITY - CONFIG.shieldRechargeSunFloor),
    0,
    1
  );
  // Always recharge a little at night, but significantly faster in daylight.
  return THREE.MathUtils.lerp(0.2, 1.0, daylight);
}

export function getShieldHotspotStrength(surfaceType, noiseLevel, signLevel, shieldActive) {
  if (!shieldActive || surfaceType !== "sand") return 0;
  return THREE.MathUtils.clamp(
    Math.max(signLevel, (noiseLevel * 0.65) + CONFIG.shieldHotspotBonus),
    0,
    1
  );
}

export function resetHoltzmanFuse() {
  state.holtzmanFuse = 0;
  sfx.holtzmanFuse.stop();
}

export function toggleShieldVisual() {
  if (flight.piloting || glider.active) return false;
  if (state.shieldActive) {
    state.shieldActive = false;
    state.shieldFlash = 1;
    broadcastWormRadio("Holtzman shield disengaged.");
    sfx.shieldToggle.play({ volumeMultiplier: 0.82, playbackRate: 0.86 });
    return true;
  }
  if (state.shieldCharge < CONFIG.shieldMinActivateCharge) {
    state.shieldFlash = Math.max(state.shieldFlash, 0.4);
    broadcastWormRadio("Shield battery too low.");
    return false;
  }
  state.shieldActive = true;
  state.shieldFlash = 1;
  broadcastWormRadio("Holtzman shield engaged.");
  sfx.shieldToggle.play({ volumeMultiplier: 1, playbackRate: 1.04 });
  return true;
}

export function updateShieldSystem(delta) {
  if (isShieldOperational()) {
    state.shieldCharge = Math.max(0, state.shieldCharge - (delta * CONFIG.shieldDrainRate));
    if (state.shieldCharge <= 0.001) {
      state.shieldCharge = 0;
      state.shieldActive = false;
      state.shieldFlash = 1;
      broadcastWormRadio("Holtzman shield depleted.");
      sfx.shieldToggle.play({ volumeMultiplier: 0.9, playbackRate: 0.8 });
    }
    return;
  }

  if (state.paused || state.shieldActive) return;

  const rechargeFactor = getShieldRechargeFactor();
  if (rechargeFactor <= 0) return;

  state.shieldCharge = Math.min(
    1,
    state.shieldCharge + (delta * CONFIG.shieldRechargeRate * rechargeFactor)
  );
}

export function updateShieldVisual(delta) {
  const shield = player.userData.shieldVisual;
  if (!shield) return;

  const effectiveActive = isShieldOperational();
  state.shieldAlpha = THREE.MathUtils.damp(
    state.shieldAlpha,
    effectiveActive ? 1 : 0,
    CONFIG.shieldTransitionSpeed,
    delta
  );
  state.shieldFlash = Math.max(0, state.shieldFlash - (delta * CONFIG.shieldFlashDecay));

  const visibleStrength = Math.max(state.shieldAlpha, state.shieldFlash * 0.75);
  shield.group.visible = visibleStrength > 0.01;
  if (!shield.group.visible) return;

  const pulse = 0.5 + (0.5 * Math.sin(state.elapsed * CONFIG.shieldPulseSpeed));
  const baseScale = 1 + (state.shieldAlpha * 0.015) + (pulse * 0.012);
  const flashScale = 1 + (state.shieldFlash * 0.18);
  const invPlayerScaleY = 1 / Math.max(0.001, player.scale.y);
  shield.group.position.y = THREE.MathUtils.lerp(2.78, 2.5, player.userData.crouchAmount);
  shield.group.scale.set(baseScale, baseScale * invPlayerScaleY, baseScale);

  shield.core.material.opacity = 0.015 + (state.shieldAlpha * 0.12) + (pulse * 0.03);
  shield.halo.material.opacity = 0.01 + (state.shieldAlpha * 0.09) + (state.shieldFlash * 0.12);
  shield.lattice.material.opacity = 0.02 + (state.shieldAlpha * 0.12) + (pulse * 0.025);

  shield.ringA.material.opacity = 0.04 + (state.shieldAlpha * 0.18);
  shield.ringB.material.opacity = 0.03 + (state.shieldAlpha * 0.14) + (pulse * 0.03);
  shield.ringA.rotation.z += delta * (0.65 + (state.shieldAlpha * 0.8));
  shield.ringB.rotation.y -= delta * (0.52 + (state.shieldAlpha * 0.7));

  sfx.shieldHum.setLevel(state.shieldAlpha * 0.9);

  shield.flashShell.material.opacity = state.shieldFlash * 0.26;
  shield.flashShell.scale.set(
    1.6 * flashScale,
    2.26 * flashScale,
    1.46 * flashScale
  );
}

// Holtzman detonation: heavy pressure wave with a soft low-end hit.
// Avoid sharp high-frequency cracks, which read like a snap or whip.
export function createHoltzmanBlast() {
  let ctx = null;
  let noiseBuf = null;

  function ensureCtx() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    const len = Math.floor(ctx.sampleRate * 5);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    return ctx;
  }

  function createSaturator(amount = 2.2) {
    const shaper = ctx.createWaveShaper();
    const samples = 512;
    const curve = new Float32Array(samples);
    for (let i = 0; i < samples; i += 1) {
      const x = (i / (samples - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * amount);
    }
    shaper.curve = curve;
    shaper.oversample = "2x";
    return shaper;
  }

  return {
    play() {
      if (!audioState.enabled) return;
      if (!ensureCtx()) return;
      if (ctx.state === "suspended") ctx.resume();
      const now = ctx.currentTime;
      const master = ctx.createGain();
      master.gain.value = CONFIG.sfxMasterVolume;
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.knee.value = 24;
      compressor.ratio.value = 4.5;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.55;
      master.connect(compressor);
      compressor.connect(ctx.destination);

      // Sub pressure: quick body hit, no click.
      const subOsc = ctx.createOscillator();
      subOsc.type = "sine";
      subOsc.frequency.setValueAtTime(44, now);
      subOsc.frequency.exponentialRampToValueAtTime(26, now + 1.25);
      const subGain = ctx.createGain();
      subGain.gain.setValueAtTime(0.0001, now);
      subGain.gain.linearRampToValueAtTime(1.1, now + 0.035);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 1.4);
      subOsc.connect(subGain);
      subGain.connect(master);
      subOsc.start(now);
      subOsc.stop(now + 1.45);

      // Low-mid boom: saturated mass around the chest instead of a sharp crack.
      const bodyOsc = ctx.createOscillator();
      bodyOsc.type = "triangle";
      bodyOsc.frequency.setValueAtTime(118, now);
      bodyOsc.frequency.exponentialRampToValueAtTime(58, now + 0.9);
      const bodyDrive = createSaturator(2.8);
      const bodyLP = ctx.createBiquadFilter();
      bodyLP.type = "lowpass";
      bodyLP.frequency.value = 360;
      bodyLP.Q.value = 0.8;
      const bodyGain = ctx.createGain();
      bodyGain.gain.setValueAtTime(0.0001, now);
      bodyGain.gain.linearRampToValueAtTime(0.72, now + 0.055);
      bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 1.1);
      bodyOsc.connect(bodyDrive);
      bodyDrive.connect(bodyLP);
      bodyLP.connect(bodyGain);
      bodyGain.connect(master);
      bodyOsc.start(now);
      bodyOsc.stop(now + 1.15);

      // Pressure wash: slow air movement, deliberately low-passed.
      const pressureNoise = ctx.createBufferSource();
      pressureNoise.buffer = noiseBuf;
      const pressureLP = ctx.createBiquadFilter();
      pressureLP.type = "lowpass";
      pressureLP.frequency.setValueAtTime(420, now);
      pressureLP.frequency.exponentialRampToValueAtTime(120, now + 1.8);
      pressureLP.Q.value = 0.9;
      const pressureGain = ctx.createGain();
      pressureGain.gain.setValueAtTime(0.0001, now);
      pressureGain.gain.linearRampToValueAtTime(0.5, now + 0.12);
      pressureGain.gain.exponentialRampToValueAtTime(0.001, now + 2.25);
      pressureNoise.connect(pressureLP);
      pressureLP.connect(pressureGain);
      pressureGain.connect(master);
      pressureNoise.start(now);
      pressureNoise.stop(now + 2.35);

      // Small grit layer for scale, kept below the low-end so it does not snap.
      const gritNoise = ctx.createBufferSource();
      gritNoise.buffer = noiseBuf;
      const gritBP = ctx.createBiquadFilter();
      gritBP.type = "bandpass";
      gritBP.frequency.value = 720;
      gritBP.Q.value = 0.75;
      const midGain = ctx.createGain();
      midGain.gain.setValueAtTime(0.0001, now);
      midGain.gain.linearRampToValueAtTime(0.18, now + 0.08);
      midGain.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
      gritNoise.connect(gritBP);
      gritBP.connect(midGain);
      midGain.connect(master);
      gritNoise.start(now);
      gritNoise.stop(now + 1);

      // Long ground rumble tail.
      const rumbleNoise = ctx.createBufferSource();
      rumbleNoise.buffer = noiseBuf;
      const rumbleLP = ctx.createBiquadFilter();
      rumbleLP.type = "lowpass";
      rumbleLP.frequency.setValueAtTime(150, now);
      rumbleLP.frequency.exponentialRampToValueAtTime(52, now + 4.2);
      rumbleLP.Q.value = 1.1;
      const rumbleGain = ctx.createGain();
      rumbleGain.gain.setValueAtTime(0.0001, now);
      rumbleGain.gain.linearRampToValueAtTime(0.46, now + 0.35);
      rumbleGain.gain.exponentialRampToValueAtTime(0.001, now + 4.75);
      rumbleNoise.connect(rumbleLP);
      rumbleLP.connect(rumbleGain);
      rumbleGain.connect(master);
      rumbleNoise.start(now);
      rumbleNoise.stop(now + 4.9);

      setTimeout(() => {
        try { master.disconnect(); } catch (e) {}
        try { compressor.disconnect(); } catch (e) {}
      }, 5200);
    },
  };
}

// Holtzman fuse: pre-blast ionization whine, start/stop semantics.
export function createHoltzmanFuse() {
  let ctx = null;
  let nodes = null;
  let active = false;

  function build() {
    if (nodes) return nodes;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();

    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    // Rising sine — ionization pitch sweep
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.value = 400;
    const oscGain = ctx.createGain();
    oscGain.gain.value = 0.22;
    osc.connect(oscGain);
    oscGain.connect(master);

    // Bandpass noise — electrical hiss
    const noiseLen = ctx.sampleRate;
    const buf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < noiseLen; i += 1) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 4200;
    bp.Q.value = 3;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.18;
    noise.connect(bp);
    bp.connect(noiseGain);
    noiseGain.connect(master);

    osc.start();
    noise.start();
    nodes = { master, osc };
    return nodes;
  }

  return {
    start() {
      if (!audioState.enabled) return;
      const n = build();
      if (!n) return;
      active = true;
      if (ctx.state === "suspended") ctx.resume();
      const now = ctx.currentTime;
      const peak = 0.28 * CONFIG.sfxMasterVolume;
      n.master.gain.cancelScheduledValues(now);
      n.master.gain.setValueAtTime(0, now);
      n.master.gain.linearRampToValueAtTime(peak, now + 0.18);
      n.osc.frequency.cancelScheduledValues(now);
      n.osc.frequency.setValueAtTime(400, now);
      n.osc.frequency.exponentialRampToValueAtTime(2800, now + 0.2);
    },
    stop() {
      if (!nodes || !active) return;
      active = false;
      const now = ctx.currentTime;
      nodes.master.gain.cancelScheduledValues(now);
      nodes.master.gain.setValueAtTime(nodes.master.gain.value, now);
      nodes.master.gain.linearRampToValueAtTime(0, now + 0.04);
    },
  };
}

export function createHoltzmanExplosion() {
  const group = new THREE.Group();
  group.visible = false;
  group.renderOrder = 12;
  const m = (color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, depthTest: false });
  const mds = (color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, depthTest: false, side: THREE.DoubleSide });

  // White core flash
  const flash = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 16), m(0xffffff));
  group.add(flash);

  // Initial fireball
  const fireball = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 16), m(0xff7700));
  group.add(fireball);

  // Ground shockwave ring (fast)
  const shockwave = new THREE.Mesh(new THREE.RingGeometry(0.88, 1.0, 64), mds(0xffee88));
  shockwave.rotation.x = -Math.PI * 0.5;
  group.add(shockwave);

  // Outer slower pressure ring
  const outerWave = new THREE.Mesh(new THREE.RingGeometry(0.92, 1.0, 64), mds(0xffffff));
  outerWave.rotation.x = -Math.PI * 0.5;
  group.add(outerWave);

  // Rising stem column
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(1, 4, 1, 12), m(0xdd6622));
  group.add(stem);

  // Mushroom cap (flattened sphere)
  const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), m(0xff9944));
  group.add(cap);

  // Cap anvil ring (torus around the cap)
  const capRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.35, 8, 48), m(0xffbb66));
  capRing.rotation.x = Math.PI * 0.5;
  group.add(capRing);

  // Dark smoke layer on top of cap
  const smoke = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), m(0x332211));
  group.add(smoke);

  scene.add(group);
  return { group, flash, fireball, shockwave, outerWave, stem, cap, capRing, smoke };
}

export function triggerHoltzmanDetonation(pos, { emitWormHotspot = true, emitNetwork = false, targetId = null } = {}) {
  resetHoltzmanFuse();
  state.lasgunFiring = false;
  sfx.lasgunHum.stop();
  sfx.holtzmanBlast.play();
  state.holtzmanExplosionTimer = 0;
  state.holtzmanExplosionDamageDealt = false;
  state.holtzmanExplosionPos.copy(pos);
  if (!mp.connected) flight.blast(state.holtzmanExplosionPos);
  state.wormShake = CONFIG.wormShakeBreach * 1.4;
  const detonationSurface = getSurfaceType(pos.x, pos.z);
  const wormEligible = emitWormHotspot
    && detonationSurface === "sand"
    && !isInsideStartMesaSafeZone(pos.x, pos.z);
  if (wormEligible) {
    emitNoiseHotspot("atomic_holtzman", pos, 1.0, {
      radius: 540,
      ttl: 30,
      signLevel: 1.0,
    });
  }
  if (emitNetwork && mp.connected) {
    mp.emit("holtzmanDetonation", {
      x: pos.x,
      y: pos.y,
      z: pos.z,
      surfaceType: detonationSurface,
      targetId,
    });
  }
  emitNoiseImpulse(0.2);
	      broadcastWormRadio("ATOMIC DETONATION — HOLTZMAN INTERACTION!");
}

export function updateHoltzmanExplosion(delta) {
  if (state.holtzmanExplosionTimer < 0) return;

  state.holtzmanExplosionTimer += delta;
  const t = state.holtzmanExplosionTimer;
  const dur = CONFIG.holtzmanExplosionDuration;

  holtzmanExplosion.group.visible = t < dur;
  holtzmanExplosion.group.position.copy(state.holtzmanExplosionPos);

  // === CORE FLASH (t 0 → 0.4s) ===
  const flashProg = Math.min(1, t / 0.4);
  holtzmanExplosion.flash.scale.setScalar(1 + flashProg * 28);
  holtzmanExplosion.flash.material.opacity = Math.max(0, 1.0 - flashProg * 1.1);

  // === FIREBALL (t 0 → 2.5s) ===
  const fireProg = Math.min(1, t / 2.5);
  holtzmanExplosion.fireball.scale.set(1 + fireProg * 22, 1 + fireProg * 18, 1 + fireProg * 22);
  holtzmanExplosion.fireball.position.y = fireProg * 6;
  holtzmanExplosion.fireball.material.opacity = Math.max(0, 0.88 * (1 - fireProg * fireProg));
  holtzmanExplosion.fireball.material.color.setRGB(
    THREE.MathUtils.lerp(1.0, 0.18, fireProg),
    THREE.MathUtils.lerp(0.6, 0.06, fireProg), 0
  );

  // === FAST GROUND SHOCKWAVE (t 0 → 0.9s) ===
  const waveProg = Math.min(1, t / 0.9);
  holtzmanExplosion.shockwave.scale.setScalar(1 + waveProg * 90);
  holtzmanExplosion.shockwave.material.opacity = Math.max(0, 0.95 * (1 - waveProg * waveProg));

  // === SLOW OUTER PRESSURE WAVE (t 0.2 → 3s) ===
  const owProg = Math.min(1, Math.max(0, (t - 0.2) / 2.8));
  holtzmanExplosion.outerWave.scale.setScalar(1 + owProg * 160);
  holtzmanExplosion.outerWave.material.opacity = Math.max(0, 0.55 * (1 - owProg));

  // === STEM / RISING COLUMN (t 0.3 → 5s) ===
  const stemStart = 0.3;
  const stemProg = Math.min(1, Math.max(0, (t - stemStart) / 4.7));
  if (stemProg > 0) {
    const stemH = stemProg * 60;
    holtzmanExplosion.stem.scale.set(1 + stemProg * 2.5, stemH, 1 + stemProg * 2.5);
    holtzmanExplosion.stem.position.y = stemH * 0.5;
    const stemFade = stemProg < 0.8 ? 1 : 1 - (stemProg - 0.8) / 0.2;
    holtzmanExplosion.stem.material.opacity = Math.min(0.72, stemProg * 3) * stemFade;
    holtzmanExplosion.stem.material.color.setRGB(
      THREE.MathUtils.lerp(0.9, 0.25, stemProg),
      THREE.MathUtils.lerp(0.45, 0.18, stemProg),
      THREE.MathUtils.lerp(0.1, 0.12, stemProg)
    );
  }

  // === MUSHROOM CAP (t 0.6 → 5.5s) ===
  const capStart = 0.6;
  const capProg = Math.min(1, Math.max(0, (t - capStart) / 4.9));
  if (capProg > 0) {
    const stemTopY = Math.min(1, Math.max(0, (t - stemStart) / 4.7)) * 60;
    holtzmanExplosion.cap.scale.set(1 + capProg * 28, 0.4 + capProg * 8, 1 + capProg * 28);
    holtzmanExplosion.cap.position.y = stemTopY + 2;
    const capFade = capProg < 0.75 ? 1 : 1 - (capProg - 0.75) / 0.25;
    holtzmanExplosion.cap.material.opacity = Math.min(0.78, capProg * 2.5) * capFade;
    holtzmanExplosion.cap.material.color.setRGB(
      THREE.MathUtils.lerp(1.0, 0.22, capProg),
      THREE.MathUtils.lerp(0.55, 0.15, capProg), 0
    );

    // Cap anvil ring
    const capR = 1 + capProg * 26;
    holtzmanExplosion.capRing.scale.set(capR, capR, capR);
    holtzmanExplosion.capRing.position.y = stemTopY + 4;
    holtzmanExplosion.capRing.material.opacity = Math.min(0.65, capProg * 2) * capFade;

    // Smoke layer on top
    holtzmanExplosion.smoke.scale.set(1 + capProg * 20, 0.3 + capProg * 5, 1 + capProg * 20);
    holtzmanExplosion.smoke.position.y = stemTopY + 10 + capProg * 12;
    holtzmanExplosion.smoke.material.opacity = Math.min(0.55, capProg * 1.8) * capFade;
  }

  // === SCREEN FLASH ===
  const screenAlpha = t < 0.06 ? t / 0.06 : Math.max(0, 1.0 - (t - 0.06) / 0.9);
  ui.explosionFlash.style.opacity = `${screenAlpha.toFixed(3)}`;

  // === DAMAGE (applied once) ===
  if (!state.holtzmanExplosionDamageDealt) {
    state.holtzmanExplosionDamageDealt = true;
    const ePos = state.holtzmanExplosionPos;
    // Player damage is server-authoritative in multiplayer.
    if (!mp.connected && !flight.piloting && state.playerHealth > 0) {
      const playerDist = ePos.distanceTo(player.position);
      if (playerDist < CONFIG.holtzmanExplosionLethalRadius) {
        state.playerHealth = 0;
        state.holtzmanDeathTimer = 2.0;
        player.userData.velocity.set(0, 0, 0);
      } else if (playerDist < CONFIG.holtzmanExplosionDamageRadius) {
        const f = 1 - (playerDist - CONFIG.holtzmanExplosionLethalRadius) /
          (CONFIG.holtzmanExplosionDamageRadius - CONFIG.holtzmanExplosionLethalRadius);
        state.playerHealth = Math.max(0, state.playerHealth - CONFIG.holtzmanExplosionDamage * f);
      }
    }
    // Practice targets and NPCs
    for (const dummy of getAllTrainingDummies()) {
      if (!dummy || dummy.dead) continue;
      const dDist = ePos.distanceTo(dummy.group.position);
      if (dDist < CONFIG.holtzmanExplosionLethalRadius) {
        killHazardTarget(dummy, 2.0, "atomic", ePos);
      } else if (dDist < CONFIG.holtzmanExplosionDamageRadius) {
        const f = 1 - (dDist - CONFIG.holtzmanExplosionLethalRadius) /
          (CONFIG.holtzmanExplosionDamageRadius - CONFIG.holtzmanExplosionLethalRadius);
        hitTarget(dummy, 1.5, CONFIG.holtzmanExplosionDamage * f, { silent: true });
      }
    }
    for (const sd of shieldedDummies) {
      if (!sd || sd.dead) continue;
      const sDist = ePos.distanceTo(sd.group.position);
      if (sDist < CONFIG.holtzmanExplosionLethalRadius) {
        killHazardTarget(sd, 2.0, "atomic", ePos);
      } else if (sDist < CONFIG.holtzmanExplosionDamageRadius) {
        const f = 1 - (sDist - CONFIG.holtzmanExplosionLethalRadius) /
          (CONFIG.holtzmanExplosionDamageRadius - CONFIG.holtzmanExplosionLethalRadius);
        hitTarget(sd, 1.5, CONFIG.holtzmanExplosionDamage * f, { silent: true, bypassShield: true });
      }
    }
    for (const npc of npcs) {
      if (!npc || npc.dead) continue;
      const nDist = ePos.distanceTo(npc.group.position);
      if (nDist < CONFIG.holtzmanExplosionLethalRadius) {
        killHazardTarget(npc, 2.0, "atomic", ePos);
      } else if (nDist < CONFIG.holtzmanExplosionDamageRadius) {
        const f = 1 - (nDist - CONFIG.holtzmanExplosionLethalRadius) /
          (CONFIG.holtzmanExplosionDamageRadius - CONFIG.holtzmanExplosionLethalRadius);
        hitTarget(npc, 1.5, CONFIG.holtzmanExplosionDamage * f, { silent: true, bypassShield: true });
      }
    }
  }

  if (t >= dur) {
    state.holtzmanExplosionTimer = -1;
    holtzmanExplosion.group.visible = false;
    ui.explosionFlash.style.opacity = "0";
  }
}

export function updateHoltzmanDeath(delta) {
  if (state.holtzmanDeathTimer < 0) return;
  state.holtzmanDeathTimer -= delta;
  if (state.holtzmanDeathTimer <= 0) {
    state.holtzmanDeathTimer = -1;
    state.deathByFall = false;
    state.deathByStorm = false;
    state.deathByPatrol = false;
    respawnAtBase({ applyMaulaLoadout: true });
  }
}

export function createShieldVisual() {
  const group = new THREE.Group();
  group.visible = false;
  group.position.y = 2.22;
  group.renderOrder = 7;

  const core = new THREE.Mesh(
    new THREE.SphereGeometry(1, 22, 22),
    new THREE.MeshBasicMaterial({
      color: 0x8eeaff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  core.scale.set(1.55, 2.18, 1.38);
  group.add(core);

  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(1, 18, 18),
    new THREE.MeshBasicMaterial({
      color: 0xd7fbff,
      transparent: true,
      opacity: 0,
      side: THREE.BackSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  halo.scale.set(1.68, 2.32, 1.5);
  group.add(halo);

  const lattice = new THREE.Mesh(
    new THREE.SphereGeometry(1, 16, 12),
    new THREE.MeshBasicMaterial({
      color: 0x73dfff,
      transparent: true,
      opacity: 0,
      wireframe: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  lattice.scale.set(1.7, 2.36, 1.54);
  group.add(lattice);

  const ringMaterial = new THREE.MeshBasicMaterial({
    color: 0xc1f6ff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const ringA = new THREE.Mesh(new THREE.TorusGeometry(1.44, 0.038, 8, 40), ringMaterial.clone());
  ringA.rotation.x = Math.PI / 2;
  ringA.scale.set(1.08, 1, 0.78);
  group.add(ringA);

  const ringB = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.03, 8, 36), ringMaterial.clone());
  ringB.position.y = 0.42;
  ringB.rotation.set(0.76, 0.14, 0.28);
  ringB.scale.set(1, 1, 0.74);
  group.add(ringB);

  const flashShell = new THREE.Mesh(
    new THREE.SphereGeometry(1, 18, 18),
    new THREE.MeshBasicMaterial({
      color: 0xf0feff,
      transparent: true,
      opacity: 0,
      side: THREE.BackSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  flashShell.scale.set(1.6, 2.26, 1.46);
  group.add(flashShell);

  return { group, core, halo, lattice, ringA, ringB, flashShell };
}
