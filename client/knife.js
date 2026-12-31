// Weapon switching and knife combat.
import * as THREE from "three";
import { spillBlood } from "./blood.js";
import { raycastWorldCollision } from "./collision.js";
import { CONFIG, randomRange } from "./config.js";
import { tryLasgunAttack } from "./lasgun.js";
import {
  camera, climbing, controls, flight, knifeHitFX, player, raptorWeapons, scene, sfx, shieldedDummies, spaceSystem, thumper,
} from "./main.js";
import { getAllTrainingDummies, tryProjectileAttack } from "./maula.js";
import { sendMoveUpdate } from "./multiplayer.js";
import { emitNoiseImpulse } from "./noise.js";
import { npcClearView, npcFacingPlayer, npcs } from "./npcs.js";
import { tempKnifeDir, tempKnifeOffset, tempProjectileCenter, tempProjectileDelta } from "./scratch.js";
import { cancelHarvest } from "./spice.js";
import { glider, mp, remotePlayers, state, wormRide } from "./state.js";
import { hitTarget } from "./targets.js";
import { setThumperActive } from "./thumper.js";
import { setLauncherModel } from "./weapon-models.js";
import { broadcastWormRadio } from "./worm.js";

const tempProjectileClosest = new THREE.Vector3();
const tempKnifeRayOrigin = new THREE.Vector3();
const tempKnifeAimCenter = new THREE.Vector3();

function getKnifeStrikeDirection(out = tempKnifeDir) {
  camera.getWorldDirection(out);
  out.y = 0;
  if (out.lengthSq() < 0.0001) {
    out.set(Math.sin(player.rotation.y), 0, Math.cos(player.rotation.y));
  } else {
    out.normalize();
  }
  return out;
}

function evaluateKnifeTarget(basePosition, aimCenter, targetRadius = 0, strikeDir = getKnifeStrikeDirection(tempKnifeDir)) {
  if (Math.abs(basePosition.y - player.position.y) > CONFIG.knifeMaxVerticalOffset) {
    return null;
  }
  // Measure from player center (not a forward-offset origin) so a touching
  // target can never overshoot into the negative-direction zone.
  tempKnifeOffset.set(
    basePosition.x - player.position.x, 0,
    basePosition.z - player.position.z
  );
  const distance = tempKnifeOffset.length();
  if (distance > CONFIG.knifeRange + targetRadius) return null;

  const hugDist = CONFIG.playerCollisionRadius + targetRadius + 0.4;
  let dot = 1;
  if (distance > 0.35) {
    tempKnifeOffset.divideScalar(distance);
    dot = tempKnifeOffset.dot(strikeDir);
    // Widen the close-in cone smoothly up to 96° (within the server's 100° limit)
    // so adjacent melee targets feel generous without producing rear ghost hits.
    const closeBlend = 1 - THREE.MathUtils.smoothstep(distance, hugDist * 0.85, hugDist + 0.6);
    const halfArcDeg = THREE.MathUtils.lerp(
      CONFIG.knifeArcDegrees * 0.5,
      CONFIG.knifeCloseArcDegrees * 0.5,
      closeBlend
    );
    if (dot < Math.cos(THREE.MathUtils.degToRad(halfArcDeg))) return null;
  }

  // Line-of-sight from the player's own chest/shoulders (never the third-person
  // camera boom behind the player, which can have rock pillars in between).
  const chestHeight = 2.8 * player.scale.y;
  tempKnifeRayOrigin.set(player.position.x, player.position.y + chestHeight, player.position.z);
  tempKnifeOffset.subVectors(aimCenter, tempKnifeRayOrigin);
  const losDist = tempKnifeOffset.length();
  const rayStop = losDist - Math.max(0.2, targetRadius * 0.85);
  if (losDist > 0.001 && rayStop > 0.15) {
    tempKnifeOffset.divideScalar(losDist);
    if (raycastWorldCollision(tempKnifeRayOrigin, tempKnifeOffset, rayStop, 0.1)) {
      return null;
    }
  }
  return {
    distance,
    dot,
    score: distance - (dot * 1.6),
  };
}

export function resolveImpactDamage(baseDamage, { headshot = false } = {}) {
  const isCritical = !headshot && Math.random() < CONFIG.critChance;
  const multiplier = headshot
    ? CONFIG.headshotMultiplier
    : isCritical ? CONFIG.critMultiplier : 1;
  return {
    damage: Math.round(baseDamage * multiplier),
    isCritical: headshot || isCritical,
    headshot,
  };
}

export function equipWeapon(weapon) {
  if (!["knife", "maula", "lasgun", "rifle", "launcher"].includes(weapon)) return false;
  if (weapon === state.equippedWeapon) return false;
  const switchingOffMaula = state.equippedWeapon === "maula" && weapon !== "maula";
  if (switchingOffMaula && state.maulaReloadTimer > 0) {
    state.maulaReloadTimer = 0;
  }

  state.equippedWeapon = weapon;
  mp.emit("equipWeapon", { weapon });
  state.knifeTimer = 0;
  state.knifeHasHit = false;
  state.maulaFireTimer = 0;
  state.lasgunFireTimer = 0;
  if (
    weapon === "maula" &&
    !state.maulaLoaded &&
    state.maulaReserveAmmo > 0 &&
    state.maulaReloadTimer <= 0
  ) {
    state.maulaReloadTimer = CONFIG.maulaReloadDuration;
  }
  const knifeRoot = player.userData.knifeRoot;
  const maulaRoot = player.userData.maulaRoot;
  const lasgunRoot = player.userData.lasgunRoot;
  if (knifeRoot) knifeRoot.visible = weapon === "knife";
  if (maulaRoot) maulaRoot.visible = weapon === "maula";
  player.userData.rifleRoot.visible = weapon === "rifle";
  player.userData.launcherRoot.visible = weapon === "launcher";
  if (weapon === "launcher") setLauncherModel(player.userData.launcherRoot, state.launcher.kind);
  if (lasgunRoot) lasgunRoot.visible = weapon === "lasgun";
  if (weapon === "knife") {
    sfx.knifeDraw.play({ volumeMultiplier: 0.9 });
  }
  return true;
}

export function tryPrimaryAttack() {
  if (climbing.state.mode === "hands" || climbing.state.mode === "mantle") return false; // both hands are on the rock
  if (flight.piloting) return raptorWeapons.pull();
  if (glider.active) return false; // both hands are on the controls
  if (spaceSystem?.isGuildPeaceActive?.()) { spaceSystem.notifyGuildPeace(); return false; }
  if (state.holstered) { state.holstered = false; return false; } // the first click draws
  if (state.equippedWeapon === "lasgun") {
    return tryLasgunAttack();
  }
  if (["rifle", "maula", "launcher"].includes(state.equippedWeapon)) {
    return tryProjectileAttack();
  }
  return tryKnifeAttack();
}

// Use the same reach, cover and facing checks for the hint and the actual
// impact. Even at touching distance, a backstab must be aimed at the bot.
function npcKnifeTarget(dir = getKnifeStrikeDirection(tempKnifeDir)) {
  let best;
  for (const npc of npcs) {
    if (npc.dead) continue;
    const pos = npc.root.position;
    tempKnifeAimCenter.set(pos.x, pos.y + 2.1, pos.z);
    const match = evaluateKnifeTarget(pos, tempKnifeAimCenter, npc.bodyHitRadius, dir);
    if (!match || (best && match.score >= best.score) || !npcClearView(npc)) continue;
    const alert = npc.alertUntil > state.elapsed;
    const aimed = match.distance > .35 && match.dot >= Math.cos(THREE.MathUtils.degToRad(CONFIG.knifeArcDegrees * .5));
    const backstab = !alert && !npc.shieldActive && aimed && npcFacingPlayer(npc) <= -Math.SQRT1_2;
    best = { npc, alert, backstab, score: match.score, impactPos: tempKnifeAimCenter.clone() };
  }
  return best;
}

export function npcKnifeHint() {
  const target = npcKnifeTarget();
  if (!target) return "";
  if (target.npc.shieldActive) return "Enemy shielded";
  if (target.alert) return "Enemy alert";
  return target.backstab ? "Backstab · " + CONFIG.npcBackstabMultiplier + "×" : "";
}

function applyLocalShieldedKnifeHit(target, impactPos, strikeDir) {
  const result = resolveImpactDamage(CONFIG.knifeShieldedDamage);
  target.shieldHitFlash = Math.max(target.shieldHitFlash ?? 0, 1.0);
  target.shieldLastHitAt = state.elapsed;
  const nextCharge = Math.max(0, (target.shieldCharge ?? 1) - CONFIG.knifeShieldDrain);
  target.shieldCharge = nextCharge;
  if (nextCharge <= 0.001) {
    target.shieldCharge = 0;
    target.shieldActive = false;
    if (target.shieldSphere) target.shieldSphere.visible = false;
    sfx.shieldToggle.play({ volumeMultiplier: 0.95, playbackRate: 0.8 });
    broadcastWormRadio("Crysknife collapsed the Holtzman shield!");
  } else {
    sfx.shieldToggle.play({ volumeMultiplier: 0.72, playbackRate: 1.34 });
  }
  hitTarget(target, result.isCritical ? 1.15 : 0.9, result.damage, {
    bypassShield: true,
    headshot: result.isCritical,
    deathKind: "knife",
    deathOrigin: player.position,
  });
  triggerKnifeImpact(impactPos, strikeDir, { shieldPierced: true });
}

function performKnifeHit() {
  const strikeDir = getKnifeStrikeDirection(tempKnifeDir);
  let best = null;
  const consider = (tier, kind, target, basePos, aimCenter, radius) => {
    const match = evaluateKnifeTarget(basePos, aimCenter, radius, strikeDir);
    if (!match) return;
    if (!best || tier < best.tier || (tier === best.tier && match.score < best.score)) {
      best = {
        tier,
        kind,
        target,
        distance: match.distance,
        score: match.score,
        impactPos: aimCenter.clone(),
      };
    }
  };

  // Tier 0: remote players (sorted by aim alignment and distance; friendly fire unchanged).
  for (const [, rp] of remotePlayers) {
    if (rp.dead || rp.data.vehicle || (typeof rp.data.health === "number" && rp.data.health <= 0)) continue;
    tempKnifeAimCenter.set(rp.mesh.position.x, rp.mesh.position.y + 2.3, rp.mesh.position.z);
    consider(0, "remote", rp, rp.mesh.position, tempKnifeAimCenter, 1.4);
  }

  // Tier 1: nearby aircraft hull.
  const craft = flight.nearestHull(player.position, tempProjectileCenter);
  if (craft) {
    consider(1, "craft", craft, tempProjectileCenter, tempProjectileCenter, 1.4);
  }

  // Tier 2: local NPCs. Only an unaware, unshielded bot can be backstabbed.
  const candidate = !best && npcKnifeTarget(strikeDir);
  if (candidate) best = { ...candidate, tier: 2, kind: "npc", target: candidate.npc };

  // Tier 3: training dummies & shielded dummies.
  for (const dummy of getAllTrainingDummies()) {
    if (!dummy || dummy.dead) continue;
    dummy.targetPivot.getWorldPosition(tempKnifeAimCenter);
    consider(3, "dummy", dummy, dummy.group.position, tempKnifeAimCenter, CONFIG.trainingDummyHitRadius);
  }
  for (const sd of shieldedDummies) {
    if (!sd || sd.dead) continue;
    sd.targetPivot.getWorldPosition(tempKnifeAimCenter);
    consider(3, "dummy", sd, sd.group.position, tempKnifeAimCenter, CONFIG.trainingDummyHitRadius);
  }

  // Tier 4: own deployed thumper.
  if (thumper.active) {
    tempKnifeAimCenter.set(
      thumper.group.position.x,
      thumper.group.position.y + 1.4,
      thumper.group.position.z
    );
    consider(4, "thumper", thumper, thumper.group.position, tempKnifeAimCenter, CONFIG.knifeThumperHitRadius);
  }

  const hit = Boolean(best);
  if (best) {
    if (best.kind === "remote") {
      const rp = best.target;
      if (best.distance > 0.01 && best.distance <= 0.35) {
        player.rotation.y = Math.atan2(
          rp.mesh.position.x - player.position.x,
          rp.mesh.position.z - player.position.z
        );
      } else {
        player.rotation.y = Math.atan2(strikeDir.x, strikeDir.z);
      }
      sendMoveUpdate();
      mp.emit("hitPlayer", { targetId: rp.data.id, attackType: "knife" });
      if (rp.data.shieldActive) {
        rp.hitFlash = Math.max(rp.hitFlash || 0, 0.55);
        rp._shieldBlockFlash = Math.max(rp._shieldBlockFlash || 0, 1.0);
        sfx.shieldToggle.play({ volumeMultiplier: 0.78, playbackRate: 1.32 });
        triggerKnifeImpact(best.impactPos, strikeDir, { shieldPierced: true });
      } else {
        triggerKnifeImpact(best.impactPos, strikeDir, { body: true });
      }
    } else if (best.kind === "craft") {
      player.rotation.y = Math.atan2(strikeDir.x, strikeDir.z);
      sfx.armorHit.play({ volumeMultiplier: 0.55, playbackRate: 1.35 });
      triggerKnifeImpact(best.impactPos, strikeDir);
    } else if (best.kind === "npc" || best.kind === "dummy") {
      const target = best.target;
      if (target.shieldActive) {
        applyLocalShieldedKnifeHit(target, best.impactPos, strikeDir);
      } else if (best.backstab) {
        hitTarget(target, 1, CONFIG.knifeDamage * CONFIG.npcBackstabMultiplier, { backstab: true, deathKind: "knife", deathOrigin: player.position });
        triggerKnifeImpact(best.impactPos, strikeDir, { body: best.kind === "npc" });
      } else {
        const result = resolveImpactDamage(CONFIG.knifeDamage);
        hitTarget(target, result.isCritical ? 1.25 : 1, result.damage, {
          headshot: result.isCritical, deathKind: "knife", deathOrigin: player.position,
        });
        triggerKnifeImpact(best.impactPos, strikeDir, { body: best.kind === "npc" });
      }
    } else if (best.kind === "thumper") {
      setThumperActive(false);
      broadcastWormRadio("Crysknife severed the thumper.");
      triggerKnifeImpact(best.impactPos, strikeDir);
    }

    if (best.kind !== "craft") sfx.hitSoft.play({ volumeMultiplier: 0.96, playbackRate: randomRange(0.94, 1.04) });
  }
  emitNoiseImpulse(hit ? CONFIG.knifeHitNoiseImpulse : CONFIG.knifeSwingNoiseImpulse);
  state.knifeHasHit = true;
}

function tryKnifeAttack() {
  if (
    state.paused ||
    !controls.isLocked ||
    wormRide.active ||
    state.wormPhase === "devour" ||
    state.wormPhase === "recover" ||
    state.holtzmanDeathTimer > 0 ||
    state.pvpDead
  ) {
    return false;
  }
  if (state.knifeTimer > 0 || state.knifeCooldown > 0) return false;

  cancelHarvest();
  const strikeDir = getKnifeStrikeDirection(tempKnifeDir);
  player.rotation.y = Math.atan2(strikeDir.x, strikeDir.z);
  state.knifeTimer = CONFIG.knifeDuration;
  state.knifeCooldown = CONFIG.knifeCooldown;
  state.knifeHasHit = false;
  state.knifeSwings = (state.knifeSwings + 1) % 256;
  triggerKnifeSlash(player);
  if (mp.connected) {
    sendMoveUpdate();
    mp.sendTimer = 0;
  }
  sfx.knifeSwing.play({ volumeMultiplier: 0.92 });
  return true;
}

export function segmentHitsSphere(start, end, center, radius) {
  tempProjectileDelta.subVectors(end, start);
  const lenSq = tempProjectileDelta.lengthSq();
  if (lenSq < 0.000001) {
    return start.distanceToSquared(center) <= radius * radius;
  }

  const t = THREE.MathUtils.clamp(
    tempProjectileClosest.subVectors(center, start).dot(tempProjectileDelta) / lenSq,
    0,
    1
  );
  tempProjectileClosest.copy(start).addScaledVector(tempProjectileDelta, t);
  return tempProjectileClosest.distanceToSquared(center) <= radius * radius;
}

export function updateKnifeCombat(delta) {
  if (state.knifeCooldown > 0) {
    state.knifeCooldown = Math.max(0, state.knifeCooldown - delta);
  }

  player.userData.knifeRoot.visible = state.equippedWeapon === "knife";
  if (state.equippedWeapon !== "knife") return;

  if (state.knifeTimer > 0) {
    const nextTimer = Math.max(0, state.knifeTimer - delta);
    const attackAlpha = 1 - (nextTimer / CONFIG.knifeDuration);
    if (!state.knifeHasHit && attackAlpha >= CONFIG.knifeHitStart) {
      performKnifeHit();
    }

    state.knifeTimer = nextTimer;
    if (state.knifeTimer === 0) {
      state.knifeHasHit = false;
    }
  }
}

export function createKnifeHitFX() {
  const geo = new THREE.SphereGeometry(0.07, 4, 3);
  const particles = Array.from({ length: 28 }, () => {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xb84428, transparent: true, opacity: 0, depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, mat, velocity: new THREE.Vector3(), timer: 0, duration: 0, gravity: 14 };
  });
  const flashGeo = new THREE.SphereGeometry(0.18, 6, 4);
  const flashes = Array.from({ length: 6 }, () => {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xff6633, transparent: true, opacity: 0,
      depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(flashGeo, mat);
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, mat, timer: 0 };
  });
  const slashSegs = 22;
  const slashPositions = [];
  const slashColors = [];
  const slashIndices = [];
  const outerColor = new THREE.Color(0xfff4dc);
  const innerColor = new THREE.Color(0xb89358);
  const tmpCol = new THREE.Color();
  for (let i = 0; i <= slashSegs; i += 1) {
    const u = i / slashSegs;
    const theta = THREE.MathUtils.lerp(-0.56, 0.56, u);
    const taper = Math.pow(Math.sin(u * Math.PI), 0.72);
    const rOuter = 2.02;
    const rInner = rOuter - (0.30 * taper);
    const yTilt = (Math.cos(theta * 1.4) * 0.08) - (theta * 0.24);
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    slashPositions.push(
      sinT * rInner, yTilt - (0.09 * taper), cosT * rInner,
      sinT * rOuter, yTilt + (0.09 * taper), cosT * rOuter
    );
    tmpCol.copy(innerColor).multiplyScalar(0.35 * taper);
    slashColors.push(tmpCol.r, tmpCol.g, tmpCol.b);
    tmpCol.copy(outerColor).multiplyScalar(0.95 * taper);
    slashColors.push(tmpCol.r, tmpCol.g, tmpCol.b);
    if (i < slashSegs) {
      const a = i * 2;
      slashIndices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const slashGeo = new THREE.BufferGeometry();
  slashGeo.setAttribute("position", new THREE.Float32BufferAttribute(slashPositions, 3));
  slashGeo.setAttribute("color", new THREE.Float32BufferAttribute(slashColors, 3));
  slashGeo.setIndex(slashIndices);
  const slashes = Array.from({ length: 6 }, () => {
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(slashGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 7;
    scene.add(mesh);
    return { mesh, mat, timer: 0, duration: 0.18, figure: null, yaw: 0 };
  });
  return { particles, flashes, slashes, _pi: 0, _fi: 0, _si: 0 };
}

export function triggerKnifeSlash(figure) {
  if (!figure || !knifeHitFX?.slashes) return;
  const fx = knifeHitFX;
  const sl = fx.slashes[fx._si % fx.slashes.length];
  fx._si++;
  sl.figure = figure;
  sl.yaw = figure.rotation.y;
  sl.duration = 0.18;
  sl.timer = sl.duration;
  sl.mesh.position.set(
    figure.position.x + Math.sin(sl.yaw) * 0.58,
    figure.position.y + (3.05 * figure.scale.y),
    figure.position.z + Math.cos(sl.yaw) * 0.58
  );
  sl.mesh.rotation.set(0.16, sl.yaw - 0.32, -0.34, "YXZ");
  sl.mesh.scale.setScalar(0.94);
  sl.mat.opacity = 0;
  sl.mesh.visible = true;
}

export function triggerKnifeImpact(pos, strikeDir, { shieldPierced = false, body = false } = {}) {
  if (body && !shieldPierced) return spillBlood(pos, strikeDir);
  const fx = knifeHitFX;
  const count = shieldPierced ? 10 : 7;
  for (let i = 0; i < count; i += 1) {
    const p = fx.particles[fx._pi % fx.particles.length];
    fx._pi++;
    const isShieldSpark = shieldPierced && i < 6;
    p.mat.color.setHex(isShieldSpark ? 0x6ee7ff : 0xb84428);
    p.gravity = isShieldSpark ? 4 : 14;
    p.mesh.position.copy(pos);
    p.velocity.set(
      strikeDir.x + (Math.random() - 0.5) * (isShieldSpark ? 2.8 : 2.0),
      (Math.random() - 0.5) * 2.0 + 0.4,
      strikeDir.z + (Math.random() - 0.5) * (isShieldSpark ? 2.8 : 2.0)
    ).normalize().multiplyScalar(randomRange(isShieldSpark ? 4.5 : 3.0, isShieldSpark ? 10.5 : 8.0));
    p.duration = randomRange(0.13, 0.28);
    p.timer = p.duration;
    p.mesh.visible = true;
  }
  const fl = fx.flashes[fx._fi % fx.flashes.length];
  fx._fi++;
  fl.mat.color.setHex(shieldPierced ? 0x66ddff : 0xff6633);
  fl.mesh.position.copy(pos);
  fl.mesh.scale.setScalar(shieldPierced ? 0.55 : 0.4);
  fl.mat.opacity = shieldPierced ? 0.92 : 0.85;
  fl.timer = 0.1;
  fl.mesh.visible = true;
}

export function updateKnifeHitFX(delta) {
  const fx = knifeHitFX;
  for (const p of fx.particles) {
    if (!p.mesh.visible) continue;
    p.timer -= delta;
    if (p.timer <= 0) { p.mesh.visible = false; continue; }
    p.velocity.y -= p.gravity * delta;
    p.mesh.position.addScaledVector(p.velocity, delta);
    const fade = p.timer / p.duration;
    p.mat.opacity = fade * 0.88;
    p.mesh.scale.setScalar(fade * 0.7 + 0.2);
  }
  for (const fl of fx.flashes) {
    if (!fl.mesh.visible) continue;
    fl.timer -= delta;
    if (fl.timer <= 0) { fl.mesh.visible = false; continue; }
    fl.mesh.scale.setScalar(0.4 + (1 - fl.timer / 0.1) * 1.1);
    fl.mat.opacity = 0.88 * (fl.timer / 0.1);
  }
  for (const sl of fx.slashes) {
    if (!sl.mesh.visible) continue;
    sl.timer -= delta;
    if (sl.timer <= 0) {
      sl.mesh.visible = false;
      sl.figure = null;
      continue;
    }
    const prog = 1 - (sl.timer / sl.duration);
    if (sl.figure) {
      sl.yaw = sl.figure.rotation.y;
      sl.mesh.position.set(
        sl.figure.position.x + Math.sin(sl.yaw) * 0.58,
        sl.figure.position.y + (3.05 * sl.figure.scale.y),
        sl.figure.position.z + Math.cos(sl.yaw) * 0.58
      );
    }
    sl.mesh.rotation.set(0.16, sl.yaw + THREE.MathUtils.lerp(-0.32, 0.36, prog), -0.34, "YXZ");
    sl.mesh.scale.setScalar(0.94 + prog * 0.18);
    sl.mat.opacity = Math.sin(prog * Math.PI) * 0.46;
  }
}
