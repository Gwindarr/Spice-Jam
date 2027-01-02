// Things that take damage: training dummies, hit numbers and death visuals.
import * as THREE from "three";
import { CONFIG } from "./config.js";
import { endDeath, startDeath } from "./player/death.js";
import { burnAway } from "./weapons/lasgun-death.js";
import { triggerKnifeImpact } from "./weapons/knife.js";
import { getAllTrainingDummies } from "./weapons/training-dummies.js";
import { npcs } from "./missions/npcs.js";
import { tempKnifeDir } from "./scratch.js";
import { setSpiceCargoVisual } from "./missions/spice.js";
import { state, ui } from "./state.js";
import { samplePlayerGroundHeight, smoothstep } from "./world/arrakis/terrain.js";

let camera, scene, sfx;
export function configureTargets(dependencies) {
  ({ camera, scene, sfx } = dependencies);
}
let shieldedDummies = [], trainingDummy;
export function setTrainingTargets(targets) {
  ({ shieldedDummies, trainingDummy } = targets);
}

export function createTrainingDummy(opts = {}) {
  const ox = opts.offsetX !== undefined ? opts.offsetX : CONFIG.trainingDummyOffsetX;
  const oz = opts.offsetZ !== undefined ? opts.offsetZ : CONFIG.trainingDummyOffsetZ;
    const baseX = Number.isFinite(opts.worldX) ? opts.worldX : CONFIG.playerStart.x + ox;
    const baseZ = Number.isFinite(opts.worldZ) ? opts.worldZ : CONFIG.playerStart.z + oz;
  const group = new THREE.Group();
  group.position.set(
    baseX,
    samplePlayerGroundHeight(baseX, baseZ),
    baseZ
  );

  const postMaterial = new THREE.MeshLambertMaterial({ color: 0x5c4633, flatShading: true });
  const braceMaterial = new THREE.MeshLambertMaterial({ color: 0x756553, flatShading: true });
  const targetMaterial = new THREE.MeshStandardMaterial({
    color: 0x7f8e93,
    emissive: 0x8c3424,
    emissiveIntensity: 0.04,
    roughness: 0.72,
    metalness: 0.06,
    flatShading: true,
  });
  const plateMaterial = new THREE.MeshBasicMaterial({
    color: 0xffb07a,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });

  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.85, 1.15, 0.46, 8),
    new THREE.MeshLambertMaterial({ color: 0x6f5a43, flatShading: true })
  );
  base.position.y = 0.23;
  base.castShadow = CONFIG.shadowEnabled;
  base.receiveShadow = CONFIG.shadowEnabled;
  group.add(base);

  const post = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.24, 3.4, 8),
    postMaterial
  );
  post.position.y = 1.9;
  post.castShadow = CONFIG.shadowEnabled;
  post.receiveShadow = CONFIG.shadowEnabled;
  group.add(post);

  const brace = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.8, 1.08),
    braceMaterial
  );
  brace.position.set(0, 3.18, -0.18);
  brace.rotation.x = 0.42;
  brace.castShadow = CONFIG.shadowEnabled;
  brace.receiveShadow = CONFIG.shadowEnabled;
  group.add(brace);

  const targetPivot = new THREE.Group();
  targetPivot.position.y = 4.15;
  group.add(targetPivot);

  const target = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.62, 1.85, 6, 12),
    targetMaterial
  );
  target.castShadow = CONFIG.shadowEnabled;
  target.receiveShadow = CONFIG.shadowEnabled;
  targetPivot.add(target);

  const frontPlate = new THREE.Mesh(
    new THREE.CircleGeometry(0.34, 18),
    plateMaterial
  );
  frontPlate.position.set(0, 0.18, 0.64);
  frontPlate.rotation.x = 0;
  targetPivot.add(frontPlate);

  const headDot = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0x20150f })
  );
  headDot.position.set(0, 0.52, 0);
  targetPivot.add(headDot);

  // Floating 3D health bar — billboarded to face camera each frame
  const healthBarGroup = new THREE.Group();
  healthBarGroup.position.set(0, 7.0, 0);
  const hpBg = new THREE.Mesh(
    new THREE.PlaneGeometry(2.2, 0.32),
    new THREE.MeshBasicMaterial({ color: 0x1a1a1a, depthWrite: false, transparent: true, opacity: 0.72 })
  );
  healthBarGroup.add(hpBg);
  const hpFill = new THREE.Mesh(
    new THREE.PlaneGeometry(2.0, 0.22),
    new THREE.MeshBasicMaterial({ color: 0x44cc44, depthWrite: false })
  );
  hpFill.position.z = 0.01;
  healthBarGroup.add(hpFill);
  group.add(healthBarGroup);
  healthBarGroup.visible = false; // replaced by HUD hit-marker + damage numbers

  let shieldSphere = null;
  if (opts.hasShield) {
    shieldSphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.8, 16, 16),
      new THREE.MeshStandardMaterial({
        color: 0x4488ff,
        emissive: 0x1133aa,
        emissiveIntensity: 0.28,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    shieldSphere.position.y = 3.9;
    shieldSphere.renderOrder = 6;
    group.add(shieldSphere);
  }
  scene.add(group);
  return {
    group,
    targetPivot,
    target,
    frontPlate,
    headDot,
    targetMaterial,
    plateMaterial,
    healthBarGroup,
    hpFill,
    health: CONFIG.dummyMaxHealth,
    maxHealth: CONFIG.dummyMaxHealth,
    dead: false,
    respawnTimer: 0,
    deadFallTimer: 0,
    deathKind: null,
    deathOrigin: null,
    deathScorch: null,
    deathSpinSeed: 0,
    spawnPos: group.position.clone(),
    hitFlash: 0,
    wobble: 0,
    respawnDelay: CONFIG.dummyRespawnDelay,
    colliderRadius: 0.72,
    colliderHeight: 5.5,
    hasShield: !!opts.hasShield,
    shieldCharge: opts.hasShield ? 1 : 0,
    shieldLastHitAt: -Infinity,
    shieldActive: !!opts.hasShield,
    shieldSphere,
    shieldHitFlash: 0,
  };
}

// ── Universal hit/kill for any damageable target (dummy, NPC, etc.) ──
// opts.silent      — no hit marker, no damage number (e.g. poison ticks)
// opts.headshot    — bigger red damage number
// opts.continuous  — damage applied this frame, but the visual number is
//                    accumulated and only emitted every ~0.2s so the screen
//                    isn't spammed by the per-frame DPS of beam weapons.
//                    Damage itself is still applied every frame.
export function hitTarget(target, intensity, damage = 0, opts = {}) {
  if (target.dead) return;
  if (damage > 0) target.onHit?.();
  if (target.shieldActive && opts.bypassShield !== true) {
    target.shieldHitFlash = Math.max(target.shieldHitFlash ?? 0, Math.max(0.35, intensity));
    return;
  }
  target.hitFlash = Math.max(target.hitFlash, intensity);
  if (target.wobble !== undefined) target.wobble = Math.max(target.wobble, intensity);
  if (damage > 0) {
    target.health = Math.max(0, target.health - damage);
    if (opts.silent !== true) {
      if (opts.continuous === true) {
        queueContinuousDamageNumber(target, damage, opts.headshot === true, opts.poison === true);
      } else {
        triggerHitFeedback(target, damage, opts.headshot === true, opts.poison === true, opts.backstab);
      }
    }
    if (target.health <= 0) killTarget(target, opts);
  }
}

// ── Hit feedback: crosshair pulse + floating damage number at hit world pos ──
const tempHitProject = new THREE.Vector3();
export function triggerDamageNumberAtPosition(pos, damage, headshot = false, poison = false, backstab = false) {
  if (!pos) return;
  if (!poison) state.hitMarkerTimer = 0.18;
  const rounded = Math.round(damage);
  if (rounded < 1) return;
  tempHitProject.set(pos.x, pos.y + 3.2, pos.z);
  tempHitProject.project(camera);
  if (tempHitProject.z > 1 || tempHitProject.z < -1) return;
  const sx = (tempHitProject.x * 0.5 + 0.5) * window.innerWidth;
  const sy = (-tempHitProject.y * 0.5 + 0.5) * window.innerHeight;
  const el = document.createElement("div");
  el.className = "damage-number" + (backstab ? " backstab" : headshot ? " crit" : poison ? " poison" : "");
  el.textContent = backstab ? "Backstab · " + rounded : String(rounded);
  el.style.left = (sx + (Math.random() - 0.5) * 24) + "px";
  el.style.top = sy + "px";
  ui.damageNumbers.appendChild(el);
  setTimeout(() => el.remove(), 1000);
}

export function triggerRemoteShieldBlockFeedback(rp, impactPos = null) {
  if (!rp) return;
  rp.hitFlash = Math.max(rp.hitFlash || 0, 0.35);
  rp._shieldBlockFlash = Math.max(rp._shieldBlockFlash || 0, 1.0);
  sfx.shieldToggle.play({ volumeMultiplier: 1.05, playbackRate: 1.28 });
  if (impactPos) {
    triggerKnifeImpact(impactPos, tempKnifeDir.set(0, 1, 0), { shielded: true, blocked: true });
  }
}

function triggerHitFeedback(target, damage, headshot, poison, backstab) {
  triggerDamageNumberAtPosition(target.group?.position ?? target.position, damage, headshot, poison, backstab);
}

// For continuous-damage weapons (lasgun beam, poison): damage already applied
// by hitTarget; bucket the visual number so we emit one per ~0.2s (poison: ~0.5s).
function queueContinuousDamageNumber(target, damage, headshot, poison = false) {
  if (!poison) state.hitMarkerTimer = 0.18;
  const accKey = poison ? "_poisonAccum" : "_dpsAccum";
  const timeKey = poison ? "_poisonLastEmit" : "_dpsLastEmit";
  const interval = poison ? 0.5 : 0.2;
  const now = state.elapsed;
  target[accKey] = (target[accKey] || 0) + damage;
  if (target[timeKey] === undefined) target[timeKey] = now;
  if (target[accKey] >= 1 && now - target[timeKey] >= interval) {
    triggerHitFeedback(target, target[accKey], headshot, poison);
    target[accKey] = 0;
    target[timeKey] = now;
  }
}

function getDeathVisualRoot(target) {
  return target?.group || target?.root || target?.mesh || null;
}

function removeDeathScorch(target) {
  if (!target?.deathScorch) return;
  scene.remove(target.deathScorch.group);
  target.deathScorch.group.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) obj.material.dispose();
  });
  target.deathScorch = null;
}

function createAtomicDeathScorch(target) {
  removeDeathScorch(target);
  const root = getDeathVisualRoot(target);
  if (!root) return;
  const px = root.position.x;
  const pz = root.position.z;
  const py = samplePlayerGroundHeight(px, pz) + 0.035;
  const mark = new THREE.Group();
  mark.position.set(px, py, pz);

  const diskMat = new THREE.MeshBasicMaterial({
    color: 0x140906,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const disk = new THREE.Mesh(new THREE.CircleGeometry(2.9, 28), diskMat);
  disk.rotation.x = -Math.PI / 2;
  mark.add(disk);

  const glassMat = new THREE.MeshBasicMaterial({
    color: 0xff9a32,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const glass = new THREE.Mesh(new THREE.RingGeometry(0.85, 3.45, 32), glassMat);
  glass.rotation.x = -Math.PI / 2;
  glass.position.y = 0.01;
  mark.add(glass);

  scene.add(mark);
  target.deathScorch = { group: mark, diskMat, glassMat, age: 0 };
}

function resetTargetDeathVisuals(target) {
  const root = getDeathVisualRoot(target);
  if (root) {
    endDeath(root);
    root.visible = true;
    root.scale.set(1, 1, 1);
  }
  removeDeathScorch(target);
  target.deathKind = null;
  target.deathOrigin = null;
  target.deathSpinSeed = 0;
}

export function resetDamageableTargetState(target, { showCargo = false } = {}) {
  if (!target) return;
  target.health = target.maxHealth ?? target.health;
  target.dead = false;
  target.deadFallTimer = 0;
  target.respawnTimer = 0;
  target.hitFlash = 0;
  target.wobble = 0;
  target.poisonTimer = 0;
  target.shieldHitFlash = 0;
  if (target.hasShield) {
    target.shieldCharge = 1;
    target.shieldLastHitAt = -Infinity;
    target.shieldActive = true;
  }
  target._dpsAccum = undefined;
  target._dpsLastEmit = undefined;
  target._poisonAccum = undefined;
  target._poisonLastEmit = undefined;
  resetTargetDeathVisuals(target);
  if (target.shieldSphere) target.shieldSphere.visible = target.shieldActive;
  const root = getDeathVisualRoot(target);
  if (root?.userData?.spiceCargoMesh) {
    setSpiceCargoVisual(root, showCargo);
  }
}

export function updateDisintegration(target, delta) {
  if (target.deathKind === "lasgun") {
    target.respawnTimer = Math.max(0, target.respawnTimer - delta);
    return target.respawnTimer <= 0;
  }
  const root = getDeathVisualRoot(target);
  if (!root) return true;
  target.deadFallTimer = Math.min(1, target.deadFallTimer + delta / 0.42);
  const blast = smoothstep(target.deadFallTimer);
  const crush = Math.max(0.035, 1 - blast);
  const spin = target.deathSpinSeed || 0;
  root.visible = target.deadFallTimer < 0.86;
  root.scale.setScalar(crush);
  root.position.y = (target.spawnPos?.y ?? root.position.y) + (blast * 1.15);
  root.rotation.x = blast * (Math.PI * 1.2);
  root.rotation.y += delta * (8 + spin * 5);
  root.rotation.z = Math.sin((blast + spin) * Math.PI * 2) * 0.7;

  if (target.deathScorch) {
    target.deathScorch.age += delta;
    const pulse = Math.max(0, 1 - target.deadFallTimer);
    target.deathScorch.group.scale.setScalar(1 + pulse * 0.24);
    target.deathScorch.diskMat.opacity = 0.42 + pulse * 0.18;
    target.deathScorch.glassMat.opacity = 0.16 + pulse * 0.28;
  }

  target.respawnTimer = Math.max(0, target.respawnTimer - delta);
  return target.respawnTimer <= 0;
}

function killTarget(target, opts = {}) {
  const deathKind = opts.deathKind ?? (opts.poison ? "poison" : "crumple");
  target.dead = true;
  target.deadFallTimer = 0;
  target.deathKind = deathKind;
  target.deathOrigin = opts.deathOrigin?.clone ? opts.deathOrigin.clone() : null;
  target.deathSpinSeed = Math.random();
  target.respawnTimer = target.respawnDelay;
  if (target.healthBarGroup) target.healthBarGroup.visible = false;
  if (target.shieldSphere) target.shieldSphere.visible = false;
  const root = getDeathVisualRoot(target);
  if (root?.userData?.spiceCargoMesh) root.userData.spiceCargoMesh.visible = false;
  if (root?.userData?.spiceGlowMesh) root.userData.spiceGlowMesh.visible = false;
  if (root?.userData.armState) startDeath(root, deathKind, { from: opts.deathOrigin });
  else if (deathKind === "lasgun" && root) burnAway(root, scene);
  if (deathKind === "atomic") createAtomicDeathScorch(target);
  if (target.onKill) target.onKill({ deathKind });
}

export function killHazardTarget(target, intensity = 1.8, deathKind = "hazard", deathOrigin = null) {
  if (!target || target.dead) return;
  hitTarget(target, intensity, target.health, {
    silent: true,
    bypassShield: true,
    deathKind,
    deathOrigin,
  });
}

export function killTargetsInRadius(center, radius, deathKind = "crumple") {
  const origin = new THREE.Vector3(center.x, 0, center.z);
  const radiusSq = radius * radius;

  for (const dummy of getAllTrainingDummies()) {
    if (!dummy || dummy.dead) continue;
    const dx = dummy.group.position.x - center.x;
    const dz = dummy.group.position.z - center.z;
    if ((dx * dx) + (dz * dz) <= radiusSq) killHazardTarget(dummy, 1.8, deathKind, origin);
  }

  for (const sd of shieldedDummies) {
    if (!sd || sd.dead) continue;
    const dx = sd.group.position.x - center.x;
    const dz = sd.group.position.z - center.z;
    if ((dx * dx) + (dz * dz) <= radiusSq) killHazardTarget(sd, 1.8, deathKind, origin);
  }

  for (const npc of npcs) {
    if (!npc || npc.dead) continue;
    const dx = npc.group.position.x - center.x;
    const dz = npc.group.position.z - center.z;
    if ((dx * dx) + (dz * dz) <= radiusSq) killHazardTarget(npc, 1.8, deathKind, origin);
  }
}

function respawnTrainingDummy(dummy = trainingDummy) {
  dummy.group.position.copy(dummy.spawnPos);
  dummy.group.rotation.set(0, 0, 0);
  dummy.targetPivot.rotation.set(0, 0, 0);
  resetDamageableTargetState(dummy);
}

export function updateShieldedDummy(delta, sd) {
  sd.hitFlash = Math.max(0, sd.hitFlash - (delta * 2.8));
  sd.wobble = Math.max(0, sd.wobble - (delta * 1.9));
  sd.shieldHitFlash = Math.max(0, sd.shieldHitFlash - (delta * 3.0));
  if (!sd.dead && sd.hasShield && sd.shieldCharge < 1 && state.elapsed - (sd.shieldLastHitAt ?? -Infinity) >= 4.5) {
    sd.shieldCharge = Math.min(1, sd.shieldCharge + delta * CONFIG.shieldRechargeRate * 2.2);
    if (!sd.shieldActive && sd.shieldCharge >= 0.35) {
      sd.shieldActive = true;
      if (sd.shieldSphere) sd.shieldSphere.visible = true;
    }
  }

  if (sd.dead) {
    if (sd.deathKind === "atomic" || sd.deathKind === "lasgun") {
      if (updateDisintegration(sd, delta)) respawnTrainingDummy(sd);
      return;
    }
    sd.deadFallTimer = Math.min(1, sd.deadFallTimer + delta / 0.55);
    const fall = sd.deadFallTimer * sd.deadFallTimer;
    sd.group.rotation.x = fall * (Math.PI * 0.48);
    sd.group.position.y = sd.spawnPos.y - fall * 1.8;
    sd.respawnTimer = Math.max(0, sd.respawnTimer - delta);
    if (sd.respawnTimer <= 0) {
      respawnTrainingDummy(sd);
    }
    return;
  }

  const idleSway = Math.sin((state.elapsed * 1.6) + 2.4) * 0.018;
  const wobbleWave = Math.sin((1 - sd.wobble) * 15.5) * sd.wobble * 0.26;
  sd.targetPivot.rotation.z = idleSway + wobbleWave;
  sd.targetPivot.rotation.x = Math.sin((1 - sd.wobble) * 8.2) * sd.wobble * 0.08;

  sd.targetMaterial.emissiveIntensity = 0.04 + (Math.min(sd.hitFlash, 1.6) * 0.5);
  sd.frontPlate.material.opacity = Math.min(0.88, 0.36 + (sd.hitFlash * 0.32));
  sd.frontPlate.scale.setScalar(1 + (sd.hitFlash * 0.18));

  // Shield sphere pulse
  sd.shieldMessageTimer = (sd.shieldMessageTimer || 0) - delta;
  if (sd.shieldSphere) {
    const pulse = 0.5 + Math.sin(state.elapsed * 2.4) * 0.5;
    const hitGlow = sd.shieldHitFlash;
    sd.shieldSphere.material.opacity = 0.14 + pulse * 0.06 + hitGlow * 0.60;
    sd.shieldSphere.material.emissiveIntensity = 0.22 + pulse * 0.10 + hitGlow * 1.4;
    const s = 1 + pulse * 0.015 + hitGlow * 0.18;
    sd.shieldSphere.scale.setScalar(s);
  }

  sd.healthBarGroup.quaternion.copy(camera.quaternion);
  const hp = sd.health / sd.maxHealth;
  sd.hpFill.scale.x = Math.max(0.001, hp);
  sd.hpFill.position.x = -(1 - Math.max(0.001, hp)) * 1.0;
  sd.hpFill.material.color.setHSL(hp * 0.33, 0.9, 0.42);
}

export function updateTrainingDummy(delta, dummy = trainingDummy, phaseOffset = 0.8) {
  dummy.hitFlash = Math.max(0, dummy.hitFlash - (delta * 2.8));
  dummy.wobble = Math.max(0, dummy.wobble - (delta * 1.9));

  if (dummy.dead) {
    if (dummy.deathKind === "atomic" || dummy.deathKind === "lasgun") {
      if (updateDisintegration(dummy, delta)) respawnTrainingDummy(dummy);
      return;
    }
    dummy.deadFallTimer = Math.min(1, dummy.deadFallTimer + delta / 0.55);
    const fall = dummy.deadFallTimer * dummy.deadFallTimer;
    dummy.group.rotation.x = fall * (Math.PI * 0.48);
    dummy.group.position.y = dummy.spawnPos.y - fall * 1.8;
    dummy.respawnTimer = Math.max(0, dummy.respawnTimer - delta);
    if (dummy.respawnTimer <= 0) respawnTrainingDummy(dummy);
    return;
  }

  const idleSway = Math.sin((state.elapsed * 1.6) + phaseOffset) * 0.018;
  const wobbleWave = Math.sin((1 - dummy.wobble) * 15.5) * dummy.wobble * 0.26;
  dummy.targetPivot.rotation.z = idleSway + wobbleWave;
  dummy.targetPivot.rotation.x = Math.sin((1 - dummy.wobble) * 8.2) * dummy.wobble * 0.08;

  const poisonStrength = THREE.MathUtils.clamp(dummy.poisonTimer / CONFIG.maulaPoisonDuration, 0, 1);
  const poisonPulse = poisonStrength > 0 ? 0.5 + Math.sin(state.elapsed * 6) * 0.5 : 0;
  dummy.targetMaterial.emissive.setRGB(
    0.55 - poisonStrength * 0.45,
    0.20 + poisonStrength * 0.55,
    0.14 - poisonStrength * 0.10
  );
  dummy.targetMaterial.emissiveIntensity = 0.04 + (Math.min(dummy.hitFlash, 1.6) * 0.5) + (poisonPulse * 0.35);
  dummy.frontPlate.material.opacity = Math.min(0.88, 0.36 + (dummy.hitFlash * 0.32));
  dummy.frontPlate.scale.setScalar(1 + (dummy.hitFlash * 0.18));

  if (dummy.poisonTimer > 0) {
    dummy.poisonTimer = Math.max(0, dummy.poisonTimer - delta);
    hitTarget(dummy, 0, CONFIG.maulaPoisonDamagePerSecond * delta, { continuous: true, poison: true });
  }

  dummy.healthBarGroup.quaternion.copy(camera.quaternion);
  const hp = dummy.health / dummy.maxHealth;
  dummy.hpFill.scale.x = Math.max(0.001, hp);
  dummy.hpFill.position.x = -(1 - Math.max(0.001, hp)) * 1.0;
  dummy.hpFill.material.color.setHSL(hp * 0.33, 0.9, 0.42);
}
