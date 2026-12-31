// The worm breaking the surface: hazard meshes and the breach animation.
import * as THREE from "three";
import { CONFIG } from "./config.js";
import { buildWormMaw, wormFlapAngle } from "./fx.js";
import { breachStyle, flight, player, scene, sfx, thumper, wormHazard, wormMaterials } from "./main.js";
import { emitNoiseImpulse } from "./noise.js";
import { mp, state } from "./state.js";
import { killTargetsInRadius } from "./targets.js";
import { sampleGroundHeight, smoothstep } from "./terrain.js";
import { setThumperActive } from "./thumper.js";
import { mirrorFocusWorm, refocusWorms, wormRecords } from "./worm-fleet.js";
import {
  anchorWormAtStrikeTarget, applyWormPull, beginDevour, beginRecoverFromDevour, broadcastWormRadio,
  finishDevour, getWormThreatFactor,
  isLocalWormDeathPhase, startWormRetreat, updateTrackedWormTarget, wormProximity,
} from "./worm.js";

const tempDevourTarget = new THREE.Vector3();

// size: this worm's girth against the standard worm, for its mouth.
export function createWormHazard(size = 1) {
  const group = new THREE.Group();
  group.visible = false;

  const warningShadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 32),
    new THREE.MeshBasicMaterial({
      color: 0x4a2d10,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );
  warningShadow.rotation.x = -Math.PI / 2;
  warningShadow.position.y = 0.04;
  group.add(warningShadow);

  const warningRing = new THREE.Mesh(
    new THREE.RingGeometry(0.82, 1, 48),
    new THREE.MeshBasicMaterial({
      color: 0xffcd74,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  warningRing.rotation.x = -Math.PI / 2;
  warningRing.position.y = 0.08;
  group.add(warningRing);

  const rippleRing = new THREE.Mesh(
    new THREE.RingGeometry(0.84, 1, 48),
    new THREE.MeshBasicMaterial({
      color: 0xe39b46,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  rippleRing.rotation.x = -Math.PI / 2;
  rippleRing.position.y = 0.06;
  group.add(rippleRing);

  const vortexOuter = new THREE.Mesh(
    new THREE.RingGeometry(0.72, 1, 36),
    new THREE.MeshBasicMaterial({
      color: 0xf0b56d,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  vortexOuter.rotation.x = -Math.PI / 2;
  vortexOuter.position.y = 0.1;
  vortexOuter.renderOrder = 6;
  group.add(vortexOuter);

  const vortexInner = new THREE.Mesh(
    new THREE.RingGeometry(0.78, 1, 28),
    new THREE.MeshBasicMaterial({
      color: 0xd98b3c,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  vortexInner.rotation.x = -Math.PI / 2;
  vortexInner.position.y = 0.16;
  vortexInner.renderOrder = 6;
  group.add(vortexInner);

  const holeDisk = new THREE.Mesh(
    new THREE.CircleGeometry(1, 40),
    new THREE.MeshBasicMaterial({
      color: 0x050302,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );
  holeDisk.rotation.x = -Math.PI / 2;
  holeDisk.position.y = 0.12;
  holeDisk.renderOrder = 8;
  group.add(holeDisk);

  const holeWell = new THREE.Mesh(
    new THREE.CylinderGeometry(1.02, 1.18, 26, 20, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x050302,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  holeWell.position.y = -12.5;
  holeWell.renderOrder = 7;
  group.add(holeWell);

  const holeRing = new THREE.Mesh(
    new THREE.TorusGeometry(1, 0.4, 14, 48),
    new THREE.MeshStandardMaterial({
      color: 0xcfa878,
      roughness: 0.95,
      transparent: true,
      opacity: 0,
    })
  );
  holeRing.rotation.x = Math.PI / 2;
  holeRing.position.y = 0.52;
  holeRing.renderOrder = 9;
  group.add(holeRing);

  const dust = new THREE.Mesh(
    new THREE.ConeGeometry(26, 55, 16, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xd19a54,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  dust.position.y = 22;
  group.add(dust);

  // The dust cone is now drawn by the particle system; keep it as an invisible handle
  // because the breach animation drives its opacity and scale.
  dust.visible = false;

  // The mouth model has a rim 22.6 units across its radius; size it to the body.
  const mouthSize = new THREE.Group();
  mouthSize.scale.setScalar((GameTuning.wormBodyRadius * size) / 22.6);
  group.add(mouthSize);
  const mouthRoot = new THREE.Group();
  mouthRoot.visible = false;
  mouthSize.add(mouthRoot);

  const mouthSpin = new THREE.Group();
  mouthRoot.add(mouthSpin);

  const maw = buildWormMaw({ materials: wormMaterials, shadows: CONFIG.shadowEnabled });
  mouthSpin.add(maw.root);
  const { mawInner, throat, lobePivots } = maw;

  scene.add(group);
  return {
    group,
    warningShadow,
    warningRing,
    rippleRing,
    vortexOuter,
    vortexInner,
    holeDisk,
    holeWell,
    holeRing,
    dust,
    mouthRoot,
    mouthSpin,
    mawInner,
    throat,
    lobePivots,
  };
}

function poseBreachMouth(wormHazard, breachStyle, emerge, progress) {
  const root = wormHazard.mouthRoot;
  let rise = 58;
  let scale = 1.01 + (emerge * 0.06);
  let slide = 0;
  breachStyle.lean = 0;
  if (breachStyle.kind === "lunge") {
    rise = 46;
    breachStyle.lean = 0.3 + (progress * 0.8);
    slide = -16 + (progress * 36);
  } else if (breachStyle.kind === "gulp") {
    rise = 37;
    scale *= 1.28;
  }
  root.position.set(breachStyle.dirX * slide, -34 + (emerge * rise), breachStyle.dirZ * slide);
  root.scale.setScalar(scale);
}

function updateWormMawPose(wormHazard, breachStyle, target, delta, openAmount, spinRate, tiltStrength) {
  const dx = player.position.x - target.x;
  const dz = player.position.z - target.z;
  const distance = Math.max(0.001, Math.hypot(dx, dz));
  const dirX = dx / distance;
  const dirZ = dz / distance;

  const targetTiltX = (-dirZ * tiltStrength) + (breachStyle.dirZ * breachStyle.lean);
  const targetTiltZ = (dirX * tiltStrength) - (breachStyle.dirX * breachStyle.lean);
  wormHazard.mouthRoot.rotation.x = THREE.MathUtils.damp(
    wormHazard.mouthRoot.rotation.x,
    targetTiltX,
    8,
    delta
  );
  wormHazard.mouthRoot.rotation.z = THREE.MathUtils.damp(
    wormHazard.mouthRoot.rotation.z,
    targetTiltZ,
    8,
    delta
  );
  wormHazard.mouthSpin.rotation.y = state.elapsed * spinRate;

  // The throat dilates a little; the flaps do most of the opening.
  const mawScaleXZ = 0.92 + (openAmount * 0.1);
  wormHazard.mawInner.scale.set(mawScaleXZ, 1, mawScaleXZ);

  const flapAngle = wormFlapAngle(openAmount);
  for (let i = 0; i < wormHazard.lobePivots.length; i += 1) {
    wormHazard.lobePivots[i].rotation.x = flapAngle + (Math.sin((state.elapsed * 5.2) + (i * 2.1)) * 0.035);
  }
}

// One worm as the server reports it: warning ring, hole, mouth and pull, at that worm's own
// strike point. Returns how hard it wants the camera shaken, and how fast to get there.
function presentNetWorm(r, delta) {
  let want = 0, rate = 7;
  const shake = (amount, speed) => { want = amount; rate = speed; return { want, rate }; };
  const hz = r.hazard, st = r.style, tg = r.target;
  // The worm that has this player shows the player's own devour and recover timing.
  const localDeathPhase = isLocalWormDeathPhase() && state.wormDevourId === r.id;
  const wormPhase = localDeathPhase ? state.wormPhase : r.phase;
  const wormTimer = localDeathPhase ? state.wormTimer : r.timer;
  tg.y = sampleGroundHeight(tg.x, tg.z);
  if (wormPhase === "idle") {
    hz.group.visible = false;
    return shake(0, 7);
  }
  hz.group.visible = true;
  if (r.netTarget.glide) {
    tg.x = THREE.MathUtils.damp(tg.x, r.netTarget.x, 12, delta);
    tg.z = THREE.MathUtils.damp(tg.z, r.netTarget.z, 12, delta);
    tg.y = sampleGroundHeight(tg.x, tg.z);
  }
  hz.group.position.copy(tg);

  if (wormPhase === "devour") {
    const progress = 1 - (wormTimer / CONFIG.wormDevourDuration);
    const sink = smoothstep(THREE.MathUtils.clamp((progress - 0.08) / 0.42, 0, 1));
    const breachRise = smoothstep(THREE.MathUtils.clamp(progress / 0.26, 0, 1));
    const reveal = smoothstep(THREE.MathUtils.clamp(
      (progress - CONFIG.wormDevourRevealStart) / (1 - CONFIG.wormDevourRevealStart),
      0,
      1
    ));
    const holeRadius = CONFIG.wormKillRadius * (1.02 + (sink * 0.23));
    if (localDeathPhase) {
      tempDevourTarget.set(
        tg.x,
        tg.y - 22,
        tg.z
      );
      if (!player.userData.deathBody) player.position.lerpVectors(state.wormDevourStart, tempDevourTarget, sink);
      player.userData.velocity.set(0, 0, 0);
      player.userData.grounded = false;
    }
    shake(wormProximity(tg) * CONFIG.wormShakeBreach * 1.15, 11);

    hz.warningShadow.material.opacity = 0.12 * (1 - sink);
    hz.warningShadow.scale.setScalar(CONFIG.wormKillRadius * (1.1 + (sink * 0.35)));
    hz.warningRing.material.opacity = 0.16 * (1 - sink);
    hz.warningRing.scale.setScalar(CONFIG.wormKillRadius * (1.2 + (sink * 0.8)));
    hz.rippleRing.material.opacity = 0.34 * (1 - sink);
    hz.rippleRing.scale.setScalar(CONFIG.wormKillRadius * (1.1 + (sink * 1.2)));
    hz.vortexOuter.material.opacity = 0.24 * (1 - sink);
    hz.vortexOuter.scale.set(holeRadius * 1.36, 1, holeRadius * 1.02);
    hz.vortexOuter.rotation.y = state.elapsed * 0.85;
    hz.vortexInner.material.opacity = 0.34 * (1 - sink);
    hz.vortexInner.scale.set(holeRadius * 1.1, 1, holeRadius * 0.82);
    hz.vortexInner.rotation.y = -state.elapsed * 1.35;
    hz.holeDisk.material.opacity = 0.54 - (sink * 0.08);
    hz.holeDisk.scale.setScalar(holeRadius);
    hz.holeWell.material.opacity = 0.76 - (sink * 0.1);
    hz.holeWell.scale.set(holeRadius * 0.96, 1, holeRadius * 0.96);
    hz.holeRing.material.opacity = 0.52 - (sink * 0.08);
    hz.holeRing.scale.setScalar(holeRadius * 1.12);
    hz.holeRing.position.y = 0.6 + (sink * 0.22);
    hz.dust.material.opacity = 0.7 * (1 - (sink * 0.28));
    hz.dust.scale.setScalar(1.02 + (sink * 0.55));
    hz.dust.position.y = 20 + (sink * 10.5);
    hz.mouthRoot.visible = true;
    hz.mouthRoot.position.y = -10 + (breachRise * 26) + (reveal * 18);
    hz.mouthRoot.position.x *= 0.88;
    hz.mouthRoot.position.z *= 0.88;
    st.lean = 0;
    hz.mouthRoot.scale.setScalar(0.98 + (breachRise * 0.16) + (reveal * 0.1));
    updateWormMawPose(
      hz, st, tg, delta,
      0.68 + (breachRise * 0.46) + (reveal * 0.12),
      1.08,
      0.1
    );
    return { want, rate };
  }

  if (wormPhase === "recover") {
    const progress = 1 - (wormTimer / CONFIG.wormRespawnDelayDuration);
    const holeRadius = CONFIG.wormKillRadius * (1.18 + (progress * 0.24));
    if (localDeathPhase) {
      player.userData.velocity.set(0, 0, 0);
      player.userData.grounded = false;
    }

    hz.warningShadow.material.opacity = 0;
    hz.warningRing.material.opacity = 0;
    hz.rippleRing.material.opacity = 0.18 * (1 - progress);
    hz.rippleRing.scale.setScalar(CONFIG.wormKillRadius * (1.6 + (progress * 1.1)));
    hz.vortexOuter.material.opacity = 0.16 * (1 - progress);
    hz.vortexOuter.scale.set(holeRadius * 1.34, 1, holeRadius);
    hz.vortexOuter.rotation.y = state.elapsed * 0.72;
    hz.vortexInner.material.opacity = 0.24 * (1 - progress);
    hz.vortexInner.scale.set(holeRadius * 1.08, 1, holeRadius * 0.82);
    hz.vortexInner.rotation.y = -state.elapsed * 1.08;
    hz.holeDisk.material.opacity = 0.42 - (progress * 0.14);
    hz.holeDisk.scale.setScalar(holeRadius);
    hz.holeWell.material.opacity = 0.58 - (progress * 0.18);
    hz.holeWell.scale.set(holeRadius * 0.98, 1, holeRadius * 0.98);
    hz.holeRing.material.opacity = 0.36 - (progress * 0.16);
    hz.holeRing.scale.setScalar(holeRadius * 1.14);
    hz.holeRing.position.y = 0.84 + (progress * 0.44);
    hz.dust.material.opacity = 0.42 - (progress * 0.16);
    hz.dust.scale.setScalar(1.28 + (progress * 0.72));
    hz.dust.position.y = 26 + (progress * 16);
    hz.mouthRoot.visible = true;
    hz.mouthRoot.position.y = 26 + (progress * 24);
    hz.mouthRoot.position.x *= 0.88;
    hz.mouthRoot.position.z *= 0.88;
    st.lean = 0;
    hz.mouthRoot.scale.setScalar(1.18 + (progress * 0.16));
    updateWormMawPose(hz, st, tg, delta, 1.16 + (progress * 0.12), 0.82, 0.04);
    shake(wormProximity(tg) * CONFIG.wormShakeBreach * 0.48, 6);
    return { want, rate };
  }

  if (wormPhase === "warning") {
    state.signLevel = Math.max(
      state.signLevel,
      CONFIG.wormWarningSignFloor * getWormThreatFactor(CONFIG.wormWarningRadius, tg)
    );
    const progress = 1 - (wormTimer / CONFIG.wormWarningDuration);
    const pulse = 0.5 + (0.5 * Math.sin(state.elapsed * 15));
    const ripple = (progress * 1.7) % 1;
    const holeOpen = smoothstep(THREE.MathUtils.clamp((progress - 0.16) / 0.62, 0, 1));
    const holeRadius = CONFIG.wormKillRadius * (0.34 + (holeOpen * 0.76));
    const dustWake = THREE.MathUtils.clamp((holeOpen - 0.3) / 0.7, 0, 1);

    applyWormPull(delta, CONFIG.wormPullWarningStrength * holeOpen, tg);

    hz.warningShadow.material.opacity = 0.14 + (pulse * 0.08);
    hz.warningShadow.scale.setScalar(CONFIG.wormWarningRadius * (0.96 + (pulse * 0.04)));
    hz.warningRing.material.opacity = 0.34 + (pulse * 0.18);
    hz.warningRing.scale.setScalar(CONFIG.wormWarningRadius * (0.92 + (pulse * 0.12)));
    hz.rippleRing.material.opacity = 0.26 * (1 - ripple);
    hz.rippleRing.scale.setScalar((CONFIG.wormWarningRadius * 0.45) + (ripple * CONFIG.wormWarningRadius));
    hz.vortexOuter.material.opacity = (0.08 + (pulse * 0.05)) * dustWake;
    hz.vortexOuter.scale.set(
      holeRadius * (1.2 + (ripple * 0.12)),
      1,
      holeRadius * (0.92 + (ripple * 0.06))
    );
    hz.vortexOuter.rotation.y = state.elapsed * 0.78;
    hz.vortexInner.material.opacity = (0.12 + (pulse * 0.06)) * dustWake;
    hz.vortexInner.scale.set(
      holeRadius * (0.92 + (ripple * 0.08)),
      1,
      holeRadius * (0.72 + (ripple * 0.05))
    );
    hz.vortexInner.rotation.y = -state.elapsed * 1.25;
    hz.holeDisk.material.opacity = 0.1 + (holeOpen * 0.5) + (pulse * 0.04);
    hz.holeDisk.scale.setScalar(holeRadius);
    hz.holeWell.material.opacity = 0.06 + (holeOpen * 0.58);
    hz.holeWell.scale.set(holeRadius * 0.96, 1, holeRadius * 0.96);
    hz.holeRing.material.opacity = 0.08 + (holeOpen * 0.5);
    hz.holeRing.scale.setScalar(holeRadius * 1.12);
    hz.holeRing.position.y = 0.36 + (holeOpen * 0.3);
    hz.dust.material.opacity = (0.04 + (pulse * 0.04)) * dustWake;
    hz.dust.scale.setScalar((0.42 + (pulse * 0.06)) + (dustWake * 0.28));
    hz.dust.position.y = 16.5 + (holeOpen * 3.6) + (pulse * 1.2);
    hz.mouthRoot.visible = false;

    shake(wormProximity(tg) * CONFIG.wormShakeWarning, 5);
    return { want, rate };
  }

  const breachElapsed = CONFIG.wormBreachDuration - wormTimer;
  const breachProgress = THREE.MathUtils.clamp(breachElapsed / CONFIG.wormBreachDuration, 0, 1);
  state.signLevel = Math.max(
    state.signLevel,
    CONFIG.wormWarningSignFloor * getWormThreatFactor(CONFIG.wormWarningRadius, tg)
  );
  const strikeActive = breachElapsed >= CONFIG.wormStrikeDelay
    && breachElapsed <= (CONFIG.wormStrikeDelay + CONFIG.wormStrikeWindow);
  const rise = smoothstep(THREE.MathUtils.clamp(breachProgress / 0.42, 0, 1));
  const settle = 1 - (smoothstep(THREE.MathUtils.clamp((breachProgress - 0.72) / 0.28, 0, 1)) * 0.24);
  const emerge = rise * settle;
  const holeRadius = CONFIG.wormKillRadius * (0.96 + (breachProgress * 0.29));

  applyWormPull(delta, CONFIG.wormPullBreachStrength * (0.45 + (emerge * 0.55)), tg);

  hz.warningShadow.material.opacity = 0.18 * (1 - breachProgress);
  hz.warningShadow.scale.setScalar(CONFIG.wormKillRadius * (1.05 + (breachProgress * 0.5)));
  hz.warningRing.material.opacity = 0.42 * (1 - breachProgress);
  hz.warningRing.scale.setScalar(CONFIG.wormKillRadius * (1 + (breachProgress * 1.5)));
  hz.rippleRing.material.opacity = 0.5 * (1 - breachProgress);
  hz.rippleRing.scale.setScalar(CONFIG.wormKillRadius * (0.8 + (breachProgress * 2.4)));
  hz.vortexOuter.material.opacity = 0.24 * (1 - (breachProgress * 0.2));
  hz.vortexOuter.scale.set(
    holeRadius * (1.32 + (breachProgress * 0.06)),
    1,
    holeRadius * (0.98 + (breachProgress * 0.04))
  );
  hz.vortexOuter.rotation.y = state.elapsed * 0.9;
  hz.vortexInner.material.opacity = 0.36 * (1 - (breachProgress * 0.16));
  hz.vortexInner.scale.set(
    holeRadius * (1.05 + (breachProgress * 0.08)),
    1,
    holeRadius * (0.78 + (breachProgress * 0.05))
  );
  hz.vortexInner.rotation.y = -state.elapsed * 1.45;
  hz.holeDisk.material.opacity = 0.56 - (breachProgress * 0.12);
  hz.holeDisk.scale.setScalar(holeRadius);
  hz.holeWell.material.opacity = 0.72 - (breachProgress * 0.08);
  hz.holeWell.scale.set(holeRadius * 0.98, 1, holeRadius * 0.98);
  hz.holeRing.material.opacity = 0.56 - (breachProgress * 0.12);
  hz.holeRing.scale.setScalar(holeRadius * 1.12);
  hz.holeRing.position.y = 0.58;
  hz.dust.material.opacity = 0.5 * (1 - breachProgress);
  hz.dust.scale.setScalar(0.82 + (breachProgress * 0.58));
  hz.dust.position.y = 19 + (breachProgress * 8.5);
  hz.mouthRoot.visible = true;
  poseBreachMouth(hz, st, emerge, breachProgress);
  updateWormMawPose(
    hz, st, tg, delta,
    0.34 + (emerge * 0.92),
    0.95,
    THREE.MathUtils.lerp(0.08, 0.4, smoothstep(THREE.MathUtils.clamp((breachProgress - 0.14) / 0.36, 0, 1)))
  );

  shake(wormProximity(tg) * CONFIG.wormShakeBreach, 9);

  if (strikeActive) {
    if (thumper.active) {
      const tdx = thumper.group.position.x - tg.x;
      const tdz = thumper.group.position.z - tg.z;
      if ((tdx * tdx) + (tdz * tdz) <= CONFIG.wormKillRadius * CONFIG.wormKillRadius) {
        setThumperActive(false);
        broadcastWormRadio("Worm consumed the thumper.");
      }
    }
    // Multiplayer target deaths are driven by the server's wormStrike event
    // so every client applies the same strike once.
  }
  return { want, rate };
}

export function updateWormBreach(delta) {
  if (mp.connected && state.wormNetVisualsEnabled) {
    // Every worm the server reports draws itself. The camera takes the hardest shake on offer.
    refocusWorms();
    let hardest = null, failed = false;
    for (const r of wormRecords()) {
      if (!r.visualsEnabled) continue;
      try {
        const shake = presentNetWorm(r, delta);
        if (!hardest || shake.want > hardest.want) hardest = shake;
      } catch (error) {
        console.error("[worm] multiplayer presentation fallback", error);
        r.visualsEnabled = false;
        r.hazard.group.visible = false;
        if (isLocalWormDeathPhase() && state.wormDevourId === r.id) failed = true;
      }
    }
    mirrorFocusWorm();
    if (!failed) {
      state.wormShake = THREE.MathUtils.damp(state.wormShake, hardest?.want ?? 0, hardest?.rate ?? 7, delta);
      return;
    }
    // The worm that has this player could not be drawn: play their death out with the local code below.
    state.wormNetVisualsEnabled = false;
  } else if (mp.connected && !isLocalWormDeathPhase()) {
    state.wormShake = THREE.MathUtils.damp(state.wormShake, 0, 7, delta);
    wormHazard.group.visible = false;
    return;
  }

  if (state.wormPhase === "idle") {
    state.wormShake = THREE.MathUtils.damp(state.wormShake, 0, 7, delta);
    wormHazard.group.visible = false;
    return;
  }

  state.wormTarget.y = sampleGroundHeight(state.wormTarget.x, state.wormTarget.z);
  wormHazard.group.visible = true;
  wormHazard.group.position.copy(state.wormTarget);

  if (state.wormPhase === "devour") {
    const progress = 1 - (state.wormTimer / CONFIG.wormDevourDuration);
    const sink = smoothstep(THREE.MathUtils.clamp((progress - 0.08) / 0.42, 0, 1));
    const breachRise = smoothstep(THREE.MathUtils.clamp(progress / 0.26, 0, 1));
    const reveal = smoothstep(THREE.MathUtils.clamp(
      (progress - CONFIG.wormDevourRevealStart) / (1 - CONFIG.wormDevourRevealStart),
      0,
      1
    ));
    const holeRadius = CONFIG.wormKillRadius * (1.02 + (sink * 0.23));
    tempDevourTarget.set(
      state.wormTarget.x,
      state.wormTarget.y - 22,
      state.wormTarget.z
    );
    if (!player.userData.deathBody) player.position.lerpVectors(state.wormDevourStart, tempDevourTarget, sink);
    player.userData.velocity.set(0, 0, 0);
    player.userData.grounded = false;
    state.wormShake = THREE.MathUtils.damp(state.wormShake, CONFIG.wormShakeBreach * 1.15, 11, delta);

    wormHazard.warningShadow.material.opacity = 0.12 * (1 - sink);
    wormHazard.warningShadow.scale.setScalar(CONFIG.wormKillRadius * (1.1 + (sink * 0.35)));
    wormHazard.warningRing.material.opacity = 0.16 * (1 - sink);
    wormHazard.warningRing.scale.setScalar(CONFIG.wormKillRadius * (1.2 + (sink * 0.8)));
    wormHazard.rippleRing.material.opacity = 0.34 * (1 - sink);
    wormHazard.rippleRing.scale.setScalar(CONFIG.wormKillRadius * (1.1 + (sink * 1.2)));
    wormHazard.vortexOuter.material.opacity = 0.24 * (1 - sink);
    wormHazard.vortexOuter.scale.set(holeRadius * 1.36, 1, holeRadius * 1.02);
    wormHazard.vortexOuter.rotation.y = state.elapsed * 0.85;
    wormHazard.vortexInner.material.opacity = 0.34 * (1 - sink);
    wormHazard.vortexInner.scale.set(holeRadius * 1.1, 1, holeRadius * 0.82);
    wormHazard.vortexInner.rotation.y = -state.elapsed * 1.35;
    wormHazard.holeDisk.material.opacity = 0.54 - (sink * 0.08);
    wormHazard.holeDisk.scale.setScalar(holeRadius);
    wormHazard.holeWell.material.opacity = 0.76 - (sink * 0.1);
    wormHazard.holeWell.scale.set(holeRadius * 0.96, 1, holeRadius * 0.96);
    wormHazard.holeRing.material.opacity = 0.52 - (sink * 0.08);
    wormHazard.holeRing.scale.setScalar(holeRadius * 1.12);
    wormHazard.holeRing.position.y = 0.6 + (sink * 0.22);
    wormHazard.dust.material.opacity = 0.7 * (1 - (sink * 0.28));
    wormHazard.dust.scale.setScalar(1.02 + (sink * 0.55));
    wormHazard.dust.position.y = 20 + (sink * 10.5);
    wormHazard.mouthRoot.visible = true;
    wormHazard.mouthRoot.position.y = -10 + (breachRise * 26) + (reveal * 18);
    wormHazard.mouthRoot.position.x *= 0.88;
    wormHazard.mouthRoot.position.z *= 0.88;
    breachStyle.lean = 0;
    wormHazard.mouthRoot.scale.setScalar(0.98 + (breachRise * 0.16) + (reveal * 0.1));
    updateWormMawPose(
      wormHazard, breachStyle, state.wormTarget, delta,
      0.68 + (breachRise * 0.46) + (reveal * 0.12),
      1.08,
      0.1
    );

    state.wormTimer = Math.max(0, state.wormTimer - delta);
    if (state.wormTimer === 0) {
      beginRecoverFromDevour();
    }
    return;
  }

  if (state.wormPhase === "recover") {
    const progress = 1 - (state.wormTimer / CONFIG.wormRespawnDelayDuration);
    const holeRadius = CONFIG.wormKillRadius * (1.18 + (progress * 0.24));

    wormHazard.warningShadow.material.opacity = 0;
    wormHazard.warningRing.material.opacity = 0;
    wormHazard.rippleRing.material.opacity = 0.18 * (1 - progress);
    wormHazard.rippleRing.scale.setScalar(CONFIG.wormKillRadius * (1.6 + (progress * 1.1)));
    wormHazard.vortexOuter.material.opacity = 0.16 * (1 - progress);
    wormHazard.vortexOuter.scale.set(holeRadius * 1.34, 1, holeRadius);
    wormHazard.vortexOuter.rotation.y = state.elapsed * 0.72;
    wormHazard.vortexInner.material.opacity = 0.24 * (1 - progress);
    wormHazard.vortexInner.scale.set(holeRadius * 1.08, 1, holeRadius * 0.82);
    wormHazard.vortexInner.rotation.y = -state.elapsed * 1.08;
    wormHazard.holeDisk.material.opacity = 0.42 - (progress * 0.14);
    wormHazard.holeDisk.scale.setScalar(holeRadius);
    wormHazard.holeWell.material.opacity = 0.58 - (progress * 0.18);
    wormHazard.holeWell.scale.set(holeRadius * 0.98, 1, holeRadius * 0.98);
    wormHazard.holeRing.material.opacity = 0.36 - (progress * 0.16);
    wormHazard.holeRing.scale.setScalar(holeRadius * 1.14);
    wormHazard.holeRing.position.y = 0.84 + (progress * 0.44);
    wormHazard.dust.material.opacity = 0.42 - (progress * 0.16);
    wormHazard.dust.scale.setScalar(1.28 + (progress * 0.72));
    wormHazard.dust.position.y = 26 + (progress * 16);
    wormHazard.mouthRoot.visible = true;
    wormHazard.mouthRoot.position.y = 26 + (progress * 24);
    wormHazard.mouthRoot.position.x *= 0.88;
    wormHazard.mouthRoot.position.z *= 0.88;
    breachStyle.lean = 0;
    wormHazard.mouthRoot.scale.setScalar(1.18 + (progress * 0.16));
    updateWormMawPose(wormHazard, breachStyle, state.wormTarget, delta, 1.16 + (progress * 0.12), 0.82, 0.04);
    state.wormShake = THREE.MathUtils.damp(state.wormShake, CONFIG.wormShakeBreach * 0.48, 6, delta);

    state.wormTimer = Math.max(0, state.wormTimer - delta);
    if (state.wormTimer === 0) {
      finishDevour();
    }
    return;
  }

  if (state.wormPhase === "warning") {
    state.signLevel = Math.max(
      state.signLevel,
      CONFIG.wormWarningSignFloor * getWormThreatFactor(CONFIG.wormWarningRadius)
    );
    const progress = 1 - (state.wormTimer / CONFIG.wormWarningDuration);
    const pulse = 0.5 + (0.5 * Math.sin(state.elapsed * 15));
    const ripple = (progress * 1.7) % 1;
    const holeOpen = smoothstep(THREE.MathUtils.clamp((progress - 0.16) / 0.62, 0, 1));
    const holeRadius = CONFIG.wormKillRadius * (0.34 + (holeOpen * 0.76));
    const dustWake = THREE.MathUtils.clamp((holeOpen - 0.3) / 0.7, 0, 1);

    updateTrackedWormTarget(delta, progress);
    applyWormPull(delta, CONFIG.wormPullWarningStrength * holeOpen);

    wormHazard.warningShadow.material.opacity = 0.14 + (pulse * 0.08);
    wormHazard.warningShadow.scale.setScalar(CONFIG.wormWarningRadius * (0.96 + (pulse * 0.04)));
    wormHazard.warningRing.material.opacity = 0.34 + (pulse * 0.18);
    wormHazard.warningRing.scale.setScalar(CONFIG.wormWarningRadius * (0.92 + (pulse * 0.12)));
    wormHazard.rippleRing.material.opacity = 0.26 * (1 - ripple);
    wormHazard.rippleRing.scale.setScalar((CONFIG.wormWarningRadius * 0.45) + (ripple * CONFIG.wormWarningRadius));
    wormHazard.vortexOuter.material.opacity = (0.08 + (pulse * 0.05)) * dustWake;
    wormHazard.vortexOuter.scale.set(
      holeRadius * (1.2 + (ripple * 0.12)),
      1,
      holeRadius * (0.92 + (ripple * 0.06))
    );
    wormHazard.vortexOuter.rotation.y = state.elapsed * 0.78;
    wormHazard.vortexInner.material.opacity = (0.12 + (pulse * 0.06)) * dustWake;
    wormHazard.vortexInner.scale.set(
      holeRadius * (0.92 + (ripple * 0.08)),
      1,
      holeRadius * (0.72 + (ripple * 0.05))
    );
    wormHazard.vortexInner.rotation.y = -state.elapsed * 1.25;
    wormHazard.holeDisk.material.opacity = 0.1 + (holeOpen * 0.5) + (pulse * 0.04);
    wormHazard.holeDisk.scale.setScalar(holeRadius);
    wormHazard.holeWell.material.opacity = 0.06 + (holeOpen * 0.58);
    wormHazard.holeWell.scale.set(holeRadius * 0.96, 1, holeRadius * 0.96);
    wormHazard.holeRing.material.opacity = 0.08 + (holeOpen * 0.5);
    wormHazard.holeRing.scale.setScalar(holeRadius * 1.12);
    wormHazard.holeRing.position.y = 0.36 + (holeOpen * 0.3);
    wormHazard.dust.material.opacity = (0.04 + (pulse * 0.04)) * dustWake;
    wormHazard.dust.scale.setScalar((0.42 + (pulse * 0.06)) + (dustWake * 0.28));
    wormHazard.dust.position.y = 16.5 + (holeOpen * 3.6) + (pulse * 1.2);
    wormHazard.mouthRoot.visible = false;

    state.wormShake = THREE.MathUtils.damp(state.wormShake, CONFIG.wormShakeWarning, 5, delta);
    state.wormTimer = Math.max(0, state.wormTimer - delta);

    if (state.wormTimer === 0) {
      state.wormPhase = "breach";
      state.wormTimer = CONFIG.wormBreachDuration;
      sfx.wormBreach.play({ volumeMultiplier: wormProximity() });
      emitNoiseImpulse(0.32);
    }
    return;
  }

  const breachElapsed = CONFIG.wormBreachDuration - state.wormTimer;
  const breachProgress = THREE.MathUtils.clamp(breachElapsed / CONFIG.wormBreachDuration, 0, 1);
  state.signLevel = Math.max(
    state.signLevel,
    CONFIG.wormWarningSignFloor * getWormThreatFactor(CONFIG.wormWarningRadius)
  );
  const strikeActive = breachElapsed >= CONFIG.wormStrikeDelay
    && breachElapsed <= (CONFIG.wormStrikeDelay + CONFIG.wormStrikeWindow);
  const rise = smoothstep(THREE.MathUtils.clamp(breachProgress / 0.42, 0, 1));
  const settle = 1 - (smoothstep(THREE.MathUtils.clamp((breachProgress - 0.72) / 0.28, 0, 1)) * 0.24);
  const emerge = rise * settle;
  const holeRadius = CONFIG.wormKillRadius * (0.96 + (breachProgress * 0.29));

  applyWormPull(delta, CONFIG.wormPullBreachStrength * (0.45 + (emerge * 0.55)));

  wormHazard.warningShadow.material.opacity = 0.18 * (1 - breachProgress);
  wormHazard.warningShadow.scale.setScalar(CONFIG.wormKillRadius * (1.05 + (breachProgress * 0.5)));
  wormHazard.warningRing.material.opacity = 0.42 * (1 - breachProgress);
  wormHazard.warningRing.scale.setScalar(CONFIG.wormKillRadius * (1 + (breachProgress * 1.5)));
  wormHazard.rippleRing.material.opacity = 0.5 * (1 - breachProgress);
  wormHazard.rippleRing.scale.setScalar(CONFIG.wormKillRadius * (0.8 + (breachProgress * 2.4)));
  wormHazard.vortexOuter.material.opacity = 0.24 * (1 - (breachProgress * 0.2));
  wormHazard.vortexOuter.scale.set(
    holeRadius * (1.32 + (breachProgress * 0.06)),
    1,
    holeRadius * (0.98 + (breachProgress * 0.04))
  );
  wormHazard.vortexOuter.rotation.y = state.elapsed * 0.9;
  wormHazard.vortexInner.material.opacity = 0.36 * (1 - (breachProgress * 0.16));
  wormHazard.vortexInner.scale.set(
    holeRadius * (1.05 + (breachProgress * 0.08)),
    1,
    holeRadius * (0.78 + (breachProgress * 0.05))
  );
  wormHazard.vortexInner.rotation.y = -state.elapsed * 1.45;
  wormHazard.holeDisk.material.opacity = 0.56 - (breachProgress * 0.12);
  wormHazard.holeDisk.scale.setScalar(holeRadius);
  wormHazard.holeWell.material.opacity = 0.72 - (breachProgress * 0.08);
  wormHazard.holeWell.scale.set(holeRadius * 0.98, 1, holeRadius * 0.98);
  wormHazard.holeRing.material.opacity = 0.56 - (breachProgress * 0.12);
  wormHazard.holeRing.scale.setScalar(holeRadius * 1.12);
  wormHazard.holeRing.position.y = 0.58;
  wormHazard.dust.material.opacity = 0.5 * (1 - breachProgress);
  wormHazard.dust.scale.setScalar(0.82 + (breachProgress * 0.58));
  wormHazard.dust.position.y = 19 + (breachProgress * 8.5);
  wormHazard.mouthRoot.visible = true;
  poseBreachMouth(wormHazard, breachStyle, emerge, breachProgress);
  updateWormMawPose(
    wormHazard, breachStyle, state.wormTarget, delta,
    0.34 + (emerge * 0.92),
    0.95,
    THREE.MathUtils.lerp(0.08, 0.4, smoothstep(THREE.MathUtils.clamp((breachProgress - 0.14) / 0.36, 0, 1)))
  );

  state.wormShake = THREE.MathUtils.damp(state.wormShake, CONFIG.wormShakeBreach, 9, delta);

  if (strikeActive) {
    // Thumper in kill zone — worm consumes it
    if (thumper.active) {
      const tdx = thumper.group.position.x - state.wormTarget.x;
      const tdz = thumper.group.position.z - state.wormTarget.z;
      if ((tdx * tdx) + (tdz * tdz) <= CONFIG.wormKillRadius * CONFIG.wormKillRadius) {
        setThumperActive(false);
        broadcastWormRadio("Worm consumed the thumper.");
      }
    }
    // Player in kill zone
    const dx = player.position.x - state.wormTarget.x;
    const dz = player.position.z - state.wormTarget.z;
    const distanceSq = (dx * dx) + (dz * dz);
    if (distanceSq <= CONFIG.wormKillRadius * CONFIG.wormKillRadius && state.surfaceType === "sand") {
      beginDevour();
      return;
    }
    killTargetsInRadius(state.wormTarget, CONFIG.wormKillRadius, "worm");
    flight.wormStrike(state.wormTarget, CONFIG.wormKillRadius);
  } else if (breachElapsed > CONFIG.wormStrikeDelay + CONFIG.wormStrikeWindow && state.surfaceType === "sand"
      && Math.hypot(player.position.x - state.wormTarget.x, player.position.z - state.wormTarget.z) <= CONFIG.wormMawRadius) {
    // The mouth itself stays deadly for the whole breach.
    beginDevour();
    return;
  }

  state.wormTimer = Math.max(0, state.wormTimer - delta);
  if (state.wormTimer === 0) {
    anchorWormAtStrikeTarget();
    state.wormPhase = "idle";
    state.wormCooldown = CONFIG.wormCooldownDuration;
    state.wormShake = 0;
    wormHazard.group.visible = false;
    startWormRetreat();
  }
}
