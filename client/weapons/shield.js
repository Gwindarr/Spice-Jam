// Holtzman shield and the explosion when a lasgun hits one.
import * as THREE from "three";
import { CONFIG } from "../config.js";
import { startDeath } from "../player/death.js";
import { getAllTrainingDummies } from "./training-dummies.js";
import { emitNoiseHotspot, emitNoiseImpulse } from "../worms/noise.js";
import { npcs } from "../missions/npcs.js";
import { respawnAtBase } from "../player/spawn.js";
import { glider, mp, state } from "../state.js";
import { hitTarget, killHazardTarget } from "./targets.js";
import { getSurfaceType, isInsideStartMesaSafeZone } from "../world/arrakis/terrain.js";
import { broadcastWormRadio } from "../worms/worm.js";

let atomicFX, audioState, flight, maxSunIntensity, player, raptorWeapons, sfx, shieldedDummies, sun;
export function configureShield(dependencies) {
  ({ atomicFX, audioState, flight, maxSunIntensity, player, raptorWeapons, sfx, shieldedDummies, sun } = dependencies);
}

export function isShieldOperational() {
  return state.shieldActive
    && state.shieldCharge > 0.001
    && state.wormPhase === "idle";
}

function getShieldRechargeFactor() {
  const daylight = THREE.MathUtils.clamp(
    (sun.intensity - CONFIG.shieldRechargeSunFloor)
      / Math.max(0.001, maxSunIntensity - CONFIG.shieldRechargeSunFloor),
    0,
    1
  );
  // Always recharge a little at night, but significantly faster in daylight.
  return THREE.MathUtils.lerp(0.2, 1.0, daylight);
}

export function getShieldHotspotStrength(surfaceType, noiseLevel, signLevel, shieldActive) {
  if (!shieldActive || surfaceType !== "sand") return 0;
  return WormAttraction.shieldStrength(noiseLevel, signLevel);
}

export function cutLasgun() {
  raptorWeapons.releaseSecondary();
  state.lasgunFiring = false;
  state.lasgunReport = "";
  state.lasgunLockUntil = performance.now() + CONFIG.holtzmanLockMs;
  sfx.lasgunHum.stop();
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
  shield.group.position.y = THREE.MathUtils.lerp(2.78, 1.9, player.userData.crouchAmount);
  shield.group.scale.setScalar(baseScale);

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

// One pressure hit followed by a filtered, rolling tail. All detonations
// share a compressor so simultaneous hits can't stack at full volume.
export function createHoltzmanBlast() {
  let ctx, noise, bus;
  function init() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 6), ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    bus = ctx.createDynamicsCompressor();
    bus.threshold.value = -16;
    bus.knee.value = 17;
    bus.ratio.value = 6;
    bus.attack.value = 0.003;
    bus.release.value = 0.32;
    bus.connect(ctx.destination);
  }

  return {
    play(strength, scale = 1) {
      if (!audioState.enabled || strength < 0.01) return;
      if (!ctx) init();
      if (!ctx) return;
      if (ctx.state === "suspended") ctx.resume();
      const now = ctx.currentTime;
      const size = THREE.MathUtils.smoothstep(scale, 0.25, 2);
      const pitch = 1.21 - 0.39 * size;
      const volume = CONFIG.sfxMasterVolume * Math.sqrt(strength);
      const attack = 0.012 + (1 - strength) * 0.065;

      function envelope(node, peak, onset, decay, end) {
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0, now);
        gain.gain.linearRampToValueAtTime(volume * peak, now + onset);
        gain.gain.exponentialRampToValueAtTime(volume * peak * 0.28, now + decay);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + end);
        node.connect(gain);
        gain.connect(bus);
      }

      // The quick downward sweep carries the hit on small speakers too.
      const body = ctx.createOscillator();
      body.frequency.setValueAtTime(164 * pitch, now);
      body.frequency.exponentialRampToValueAtTime(63 * pitch, now + 0.085);
      body.frequency.exponentialRampToValueAtTime(31 * pitch, now + 0.44);
      envelope(body, 0.86, attack, 0.29, 1.2);
      body.start(now);
      body.stop(now + 1.21);

      function wash(high, low, peak, onset, decay, end) {
        const source = ctx.createBufferSource();
        source.buffer = noise;
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(high * pitch, now);
        filter.frequency.exponentialRampToValueAtTime(low * pitch, now + decay);
        filter.Q.value = 1.2;
        source.connect(filter);
        envelope(filter, peak, onset, decay, end);
        source.start(now, Math.random() * (noise.duration - end - 0.05));
        source.stop(now + end + 0.02);
      }
      // The air absorbs the upper frequencies first. Bigger yields leave
      // a deeper, longer rumble without a second impact or a delay line.
      wash(380 + 840 * strength, 230, 1.75, attack, 0.34, 1.55);
      wash(285, 105, 3.1, 0.09, 0.86 + size * 0.43, 3.2 + size);
      wash(122, 67, 3.6, 0.28, 1.48 + size * 0.84, 3.6 + size * 2.1);
    },
  };
}

export function triggerHoltzmanDetonation(pos) {
  // Networked combat waits for the authoritative result. Practice dummies
  // are private to this page and cannot cause damage to networked players.
  const gunner = flight.pilot?.model.group.position ??
    player.userData.lasgunMuzzle.getWorldPosition(new THREE.Vector3());
  showReaction(ThopterKit.reaction(gunner, pos), true);
}

export function showReaction({ outcome, points }, ours) {
  if (ours) {
    cutLasgun();
    state.lasgunReport = {
      none: "Shield held · No blast", gunner: "Backfire · Blast at your gun",
      shield: "Blast at target shield", both: "Blast at both ends",
    }[outcome];
  }
  if (!points.length) {
    if (ours) sfx.shieldToggle.play({ playbackRate: 1.24 });
    return;
  }
  const strength = atomicFX.burst(points, player.position);
  if (!mp.connected) {
    for (const point of points) {
      if (getSurfaceType(point.x, point.z) === "sand" && !isInsideStartMesaSafeZone(point.x, point.z)) {
        emitNoiseHotspot("atomic_holtzman", point, 1, { radius: 540, ttl: 30, signLevel: 1 });
      }
    }
    const aboard = flight.piloting;
    flight.blast(points);
    if (!aboard && state.playerHealth > 0 && state.holtzmanDeathTimer <= 0) {
      const amount = ThopterKit.reactionDamage(player.position, points);
      state.playerHealth = Math.max(0, state.playerHealth - amount);
      if (!state.playerHealth) {
        state.holtzmanDeathTimer = 2;
        startDeath(player, "atomic", { from: points.reduce((a, b) => player.position.distanceTo(a) < player.position.distanceTo(b) ? a : b), velocity: player.userData.velocity });
        player.userData.velocity.set(0, 0, 0);
      }
    }
  }
  for (const actor of new Set([...getAllTrainingDummies(), ...shieldedDummies, ...npcs])) {
    if (!actor || actor.dead) continue;
    const pos = actor.group.position;
    const amount = ThopterKit.reactionDamage(pos, points);
    if (amount >= actor.health) {
      const nearest = points.reduce((a, b) => pos.distanceTo(a) < pos.distanceTo(b) ? a : b);
      killHazardTarget(actor, 2, "atomic", new THREE.Vector3().copy(nearest));
    } else if (amount > 0) hitTarget(actor, 1.5, amount, { silent: true, bypassShield: true });
  }
  if (strength > 0) emitNoiseImpulse(0.2 * strength);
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
