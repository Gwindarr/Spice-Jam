import * as THREE from "three";
import { CONFIG, randomRange } from "../config.js";
import { tempProjectileDelta, tempUp } from "../scratch.js";
import { glowSprite } from "./glow.js";

export function createLasgunEffects(scene, player, state) {
  const beam = createLasgunBeam(scene);
  const rocks = createLasgunRockFX(scene);
  return {
    beam,
    hitRock: (pos, normal) => triggerLasgunRockHit(rocks, pos, normal),
    update(delta) {
      drawBeam(beam, player, state);
      updateLasgunRockFX(rocks, delta);
    },
  };
}

function createLasgunRockFX(scene) {
  const Z_AXIS = new THREE.Vector3(0, 0, 1);
  const tempQ = new THREE.Quaternion();
  const tempVelDir = new THREE.Vector3();

  // Outer scorch (dark soot, slow fade) + inner hot ring (orange, fast
  // fade, additive). Two meshes per slot so the burn reads as a *burn*
  // and not a flat decal.
  const scorchGeo = new THREE.CircleGeometry(0.4, 16);
  const scorches = Array.from({ length: 12 }, () => {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x0d0700, transparent: true, opacity: 0,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh(scorchGeo, mat);
    mesh.visible = false;
    scene.add(mesh);

    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xff7722, transparent: true, opacity: 0,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
      blending: THREE.AdditiveBlending,
    });
    const innerMesh = new THREE.Mesh(scorchGeo, innerMat);
    innerMesh.visible = false;
    scene.add(innerMesh);

    return { mesh, mat, innerMesh, innerMat, timer: 0, duration: 5, innerTimer: 0, innerDuration: 0.55 };
  });

  // Sparks — bumped from 3,2 to 6,4 segments so they're not visibly
  // bipyramids. Per-frame they get oriented along velocity and scaled
  // non-uniformly so they read as molten ejecta streaks.
  const sparkGeo = new THREE.SphereGeometry(0.06, 6, 4);
  const sparks = Array.from({ length: 30 }, () => {
    const mat = new THREE.MeshBasicMaterial({ color: 0xff8800 });
    const mesh = new THREE.Mesh(sparkGeo, mat.clone());
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, mat: mesh.material, velocity: new THREE.Vector3(), timer: 0, duration: 0 };
  });

  const flashGeo = new THREE.CircleGeometry(1, 16);
  const flashes = Array.from({ length: 4 }, () => {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffcc44, transparent: true, opacity: 0,
      depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
    });
    const mesh = new THREE.Mesh(flashGeo, mat);
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, mat, timer: 0 };
  });

  return { scorches, sparks, flashes, Z_AXIS, tempQ, tempVelDir, _si: 0, _pi: 0, _fi: 0 };
}

function triggerLasgunRockHit(fx, pos, normal) {
  fx.tempQ.setFromUnitVectors(fx.Z_AXIS, normal);

  // Scorch mark — outer dark soot decal
  const sc = fx.scorches[fx._si % fx.scorches.length];
  fx._si++;
  const scorchScale = randomRange(0.5, 1.1);
  sc.mesh.position.copy(pos).addScaledVector(normal, 0.03);
  sc.mesh.quaternion.copy(fx.tempQ);
  sc.mesh.scale.setScalar(scorchScale);
  sc.mat.opacity = 0.72;
  sc.timer = 5.0;
  sc.duration = 5.0;
  sc.mesh.visible = true;

  // Inner hot ring — bright orange that fades quickly, sells the burn
  sc.innerMesh.position.copy(pos).addScaledVector(normal, 0.035);
  sc.innerMesh.quaternion.copy(fx.tempQ);
  sc.innerMesh.scale.setScalar(scorchScale * 0.46);
  sc.innerMat.opacity = 0.92;
  sc.innerTimer = sc.innerDuration;
  sc.innerMesh.visible = true;

  // Spark burst
  for (let i = 0; i < 6; i += 1) {
    const sp = fx.sparks[fx._pi % fx.sparks.length];
    fx._pi++;
    sp.mesh.position.copy(pos);
    const speed = randomRange(1.8, 5.0);
    sp.velocity.set(
      normal.x + (Math.random() - 0.5) * 0.9,
      normal.y + (Math.random() - 0.5) * 0.9,
      normal.z + (Math.random() - 0.5) * 0.9
    ).normalize().multiplyScalar(speed);
    sp.duration = randomRange(0.22, 0.52);
    sp.timer = sp.duration;
    sp.mat.color.setHex(Math.random() > 0.4 ? 0xffaa00 : 0xff5500);
    sp.mesh.scale.setScalar(1);
    sp.mesh.visible = true;
  }

  // Impact flash
  const fl = fx.flashes[fx._fi % fx.flashes.length];
  fx._fi++;
  fl.mesh.position.copy(pos).addScaledVector(normal, 0.04);
  fl.mesh.quaternion.copy(fx.tempQ);
  fl.mesh.scale.setScalar(0.04);
  fl.mat.opacity = 0.95;
  fl.timer = 0.14;
  fl.mesh.visible = true;
}

function updateLasgunRockFX(fx, delta) {

  for (const sc of fx.scorches) {
    if (sc.mesh.visible) {
      sc.timer -= delta;
      if (sc.timer <= 0) {
        sc.mesh.visible = false;
      } else {
        sc.mat.opacity = 0.72 * (sc.timer / sc.duration);
      }
    }
    // Inner hot ring — independent fast fade so it disappears while the
    // outer soot decal lingers for the full 5s.
    if (sc.innerMesh.visible) {
      sc.innerTimer -= delta;
      if (sc.innerTimer <= 0) {
        sc.innerMesh.visible = false;
      } else {
        sc.innerMat.opacity = 0.92 * (sc.innerTimer / sc.innerDuration);
      }
    }
  }

  for (const sp of fx.sparks) {
    if (!sp.mesh.visible) continue;
    sp.timer -= delta;
    if (sp.timer <= 0) { sp.mesh.visible = false; continue; }
    sp.velocity.y -= 16 * delta;
    sp.mesh.position.addScaledVector(sp.velocity, delta);
    // Velocity-aligned stretch — the long axis grows with current speed
    // so fast sparks read as motion-blur streaks, slow ones round out.
    const speed = sp.velocity.length();
    const fade = sp.timer / sp.duration;
    const stretch = THREE.MathUtils.clamp(speed * 0.18, 0.5, 2.6);
    sp.mesh.scale.set(0.55 * fade, stretch * fade, 0.55 * fade);
    if (speed > 0.01) {
      fx.tempVelDir.copy(sp.velocity).divideScalar(speed);
      sp.mesh.quaternion.setFromUnitVectors(tempUp, fx.tempVelDir);
    }
  }

  for (const fl of fx.flashes) {
    if (!fl.mesh.visible) continue;
    fl.timer -= delta;
    if (fl.timer <= 0) { fl.mesh.visible = false; continue; }
    const t = 1 - (fl.timer / 0.14);
    fl.mesh.scale.setScalar(0.04 + t * 0.72);
    fl.mat.opacity = 0.95 * (fl.timer / 0.14);
  }
}

function createLasgunBeam(scene) {
  const group = new THREE.Group();
  group.visible = false;
  group.renderOrder = 8;

  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.05, 1, 8),
    new THREE.MeshBasicMaterial({
      color: 0x9cf2ff,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    })
  );
  group.add(core);

  const glow = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.11, 1, 8),
    new THREE.MeshBasicMaterial({
      color: 0x5ed3ff,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    })
  );
  group.add(glow);

  const flash = glowSprite(0x9cf2ff);
  const impactFlash = glowSprite(0xddfaff);
  group.add(flash, impactFlash);

  // Dynamic lights — cyan glow at the muzzle and at the impact point.
  // Intensity is driven each frame by updateLasgunCombat from the beam alpha.
  // They stay in the scene while the beam is hidden. A light that comes and goes changes
  // the light count, and every lit shader is rebuilt for it: a freeze on the first shot.
  const muzzleLight = new THREE.PointLight(0x9cf2ff, 0, 14, 2);
  const impactLight = new THREE.PointLight(0xb6f5ff, 0, 10, 2);
  const lights = new THREE.Group();
  lights.add(muzzleLight, impactLight);

  scene.add(group, lights);
  // Base colors stashed for charge-state tinting (lerped toward `strained`
  // each frame in drawBeam as state.lasgunCharge drops).
  return {
    group, lights, core, glow, flash, impactFlash, muzzleLight, impactLight,
    baseCoreColor: new THREE.Color(0x9cf2ff),
    baseGlowColor: new THREE.Color(0x5ed3ff),
    baseFlashColor: new THREE.Color(0xc9fbff),
    baseImpactFlashColor: new THREE.Color(0xddfaff),
    baseMuzzleLightColor: new THREE.Color(0x9cf2ff),
    baseImpactLightColor: new THREE.Color(0xb6f5ff),
    strainedColor: new THREE.Color(0xff4a18),
  };
}

function drawBeam(lasgunBeam, player, state) {
  // Spin-up swell — sin half-wave on (1 - timer/duration), peaks mid-curve
  const spinUpProgress = state.lasgunSpinUpTimer > 0
    ? 1 - (state.lasgunSpinUpTimer / CONFIG.lasgunSpinUpDuration)
    : 0;
  const spinUpSwell = state.lasgunSpinUpTimer > 0
    ? Math.sin(spinUpProgress * Math.PI)
    : 0;

  const beamVisible = state.lasgunBeamTimer > 0;
  lasgunBeam.group.visible = beamVisible;
  if (!beamVisible) lasgunBeam.muzzleLight.intensity = lasgunBeam.impactLight.intensity = 0;
  if (beamVisible) {
    if (!state.lasgunFiring) player.userData.lasgunMuzzle.getWorldPosition(state.lasgunBeamStart);
    tempProjectileDelta.subVectors(state.lasgunBeamEnd, state.lasgunBeamStart);
    const length = Math.max(0.001, tempProjectileDelta.length());
    lasgunBeam.group.position.copy(state.lasgunBeamStart);
    lasgunBeam.group.quaternion.setFromUnitVectors(tempUp, tempProjectileDelta.normalize());
    lasgunBeam.lights.position.copy(lasgunBeam.group.position);
    lasgunBeam.lights.quaternion.copy(lasgunBeam.group.quaternion);
    // Charge-state tint — strain ramps 0→1 as charge drops from 50%→0%
    const strain = THREE.MathUtils.clamp(1 - state.lasgunCharge / 0.5, 0, 1);
    const strained = lasgunBeam.strainedColor;
    lasgunBeam.core.material.color.copy(lasgunBeam.baseCoreColor).lerp(strained, strain);
    lasgunBeam.glow.material.color.copy(lasgunBeam.baseGlowColor).lerp(strained, strain);
    lasgunBeam.flash.material.color.copy(lasgunBeam.baseFlashColor).lerp(strained, strain);
    lasgunBeam.impactFlash.material.color.copy(lasgunBeam.baseImpactFlashColor).lerp(strained, strain);
    lasgunBeam.muzzleLight.color.copy(lasgunBeam.baseMuzzleLightColor).lerp(strained, strain);
    lasgunBeam.impactLight.color.copy(lasgunBeam.baseImpactLightColor).lerp(strained, strain);
    // Per-frame animation — desync core and glow throb so the beam wobbles organically
    const throbCore = 1 + Math.sin(state.elapsed * 30) * 0.08;
    const throbGlow = 1 + Math.sin(state.elapsed * 22 + 0.7) * 0.16;
    lasgunBeam.core.position.set(0, length * 0.5, 0);
    lasgunBeam.glow.position.set(0, length * 0.5, 0);
    lasgunBeam.core.scale.set(throbCore, length, throbCore);
    lasgunBeam.glow.scale.set(throbGlow, length, throbGlow);
    lasgunBeam.flash.position.set(0, 0, 0);
    // Spin-up swell — punches the muzzle flash size and brightness mid-curve
    lasgunBeam.flash.scale.setScalar(1 + spinUpSwell * .85);
    const alpha = state.lasgunFiring ? 1.0 : (state.lasgunBeamTimer / CONFIG.lasgunBeamDuration);
    lasgunBeam.core.material.opacity = alpha * .92;
    lasgunBeam.glow.material.opacity = alpha * .32;
    lasgunBeam.flash.material.opacity = alpha * (.84 + spinUpSwell * .16);
    // Impact-end glow — sits where the beam meets the rock, scale-pulses
    const impactPulse = 1 + Math.sin(state.elapsed * 18) * 0.18;
    lasgunBeam.impactFlash.position.set(0, length, 0);
    lasgunBeam.impactFlash.scale.setScalar(impactPulse * 1.65);
    lasgunBeam.impactFlash.material.opacity = alpha * 0.95;
    // Dynamic lights — muzzle pegged at start, impact pegged at far end,
    // both with high-frequency intensity flicker for live-energy feel.
    // Spin-up boosts the muzzle light briefly so the ignition lights up
    // the gun and the player's right side in time with the audio swell.
    const flicker = Math.sin(state.elapsed * 47) * 0.12;
    lasgunBeam.muzzleLight.intensity = alpha * (8 + flicker * 6) + spinUpSwell * 14;
    lasgunBeam.impactLight.position.set(0, length, 0);
    lasgunBeam.impactLight.intensity = alpha * (12 + flicker * 8);
  }

  player.userData.lasgunRoot.visible = state.equippedWeapon === "lasgun";
}
