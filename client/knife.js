// Weapon switching and knife combat.
import * as THREE from "three";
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
import { glider, mp, remotePlayers, state } from "./state.js";
import { hitTarget, triggerRemoteShieldBlockFeedback } from "./targets.js";
import { setThumperActive } from "./thumper.js";
import { setLauncherModel } from "./weapon-models.js";
import { broadcastWormRadio } from "./worm.js";

const tempProjectileClosest = new THREE.Vector3();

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

function testKnifeHitTarget(targetPosition, targetRadius = 0) {
  const strikeDir = getKnifeStrikeDirection(tempKnifeDir);
  // Measure from player center (not a forward-offset origin) so a touching
  // target can never overshoot into the negative-direction zone.
  tempKnifeOffset.set(
    targetPosition.x - player.position.x, 0,
    targetPosition.z - player.position.z
  );
  const distance = tempKnifeOffset.length();
  if (distance > CONFIG.knifeRange + targetRadius) return false;

  // Hug-distance auto-hit — if you're touching the target collider, the
  // knife always lands regardless of facing. No more "swung at empty air"
  // when standing right next to an enemy.
  const hugDist = CONFIG.playerCollisionRadius + targetRadius + 0.4;
  if (distance < hugDist) return true;

  tempKnifeOffset.divideScalar(distance);
  const arcThreshold = Math.cos(THREE.MathUtils.degToRad(CONFIG.knifeArcDegrees * 0.5));
  if (tempKnifeOffset.dot(strikeDir) < arcThreshold) return false;

  // Line-of-sight — ray from player eye to target centre.
  // Stop just short of the target surface so it doesn't self-block.
  // Hug-distance hits already returned true above; no wall fits there.
  tempKnifeOffset.subVectors(targetPosition, camera.position);
  const losDist = tempKnifeOffset.length();
  if (losDist > 0.001) {
    tempKnifeOffset.divideScalar(losDist);
    if (raycastWorldCollision(camera.position, tempKnifeOffset, losDist - targetRadius, 0.15)) {
      return false;
    }
  }
  return true;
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
function npcKnifeTarget() {
  const dir = getKnifeStrikeDirection(tempKnifeDir);
  for (const npc of npcs) {
    if (npc.dead) continue;
    const offset = tempKnifeOffset.subVectors(npc.root.position, player.position);
    if (offset.lengthSq() > (CONFIG.knifeRange + npc.bodyHitRadius) ** 2) continue;
    offset.y = 0;
    const touching = offset.length() < CONFIG.playerCollisionRadius + npc.bodyHitRadius + .4;
    const aimed = offset.normalize().dot(dir) >= Math.cos(THREE.MathUtils.degToRad(CONFIG.knifeArcDegrees * .5));
    if ((!aimed && !touching) || !npcClearView(npc)) continue;
    const alert = npc.alertUntil > state.elapsed;
    const backstab = !alert && !npc.shieldActive && aimed && npcFacingPlayer(npc) <= -Math.SQRT1_2;
    return { npc, alert, backstab };
  }
}

export function npcKnifeHint() {
  const target = npcKnifeTarget();
  if (!target) return "";
  if (target.npc.shieldActive) return "Enemy shielded";
  if (target.alert) return "Enemy alert";
  return target.backstab ? "Backstab · " + CONFIG.npcBackstabMultiplier + "×" : "";
}

function performKnifeHit() {
  let hit = false;
  const strikeDir = getKnifeStrikeDirection(tempKnifeDir);

  if (
    thumper.active &&
    testKnifeHitTarget(thumper.group.position, CONFIG.knifeThumperHitRadius)
  ) {
    setThumperActive(false);
    broadcastWormRadio("Crysknife severed the thumper.");
    triggerKnifeImpact(thumper.group.position, strikeDir);
    hit = true;
  }

  if (!hit) {
    for (const dummy of getAllTrainingDummies()) {
      if (!dummy || dummy.dead) continue;
      if (testKnifeHitTarget(dummy.group.position, CONFIG.trainingDummyHitRadius)) {
        hitTarget(dummy, 1, resolveImpactDamage(CONFIG.knifeDamage).damage);
        dummy.targetPivot.getWorldPosition(tempProjectileCenter);
        triggerKnifeImpact(tempProjectileCenter, strikeDir);
        hit = true;
        break;
      }
    }
  }

  if (!hit) {
    for (const sd of shieldedDummies) {
      if (!sd || sd.dead) continue;
      if (testKnifeHitTarget(sd.group.position, CONFIG.trainingDummyHitRadius)) {
        sd.targetPivot.getWorldPosition(tempProjectileCenter);
        sd.shieldHitFlash = Math.max(sd.shieldHitFlash ?? 0, 1.0);
        triggerKnifeImpact(tempProjectileCenter, strikeDir);
        hit = true;
        break;
      }
    }
  }

  const target = !hit && npcKnifeTarget();
  if (target) {
    const { npc, backstab } = target;
    tempProjectileCenter.copy(npc.root.position).y += 1.2;
    const damage = backstab ? CONFIG.knifeDamage * CONFIG.npcBackstabMultiplier : resolveImpactDamage(CONFIG.knifeDamage).damage;
    hitTarget(npc, 1, damage, { backstab });
    triggerKnifeImpact(tempProjectileCenter, strikeDir);
    hit = true;
  }

  // A blade rings against armor without cutting the hull.
  if (!hit) {
    const craft = flight.nearestHull(player.position, tempProjectileCenter);
    if (craft && testKnifeHitTarget(tempProjectileCenter, 1.4)) {
      player.rotation.y = Math.atan2(strikeDir.x, strikeDir.z);
      sfx.armorHit.play({ volumeMultiplier: 0.55, playbackRate: 1.35 });
      triggerKnifeImpact(tempProjectileCenter, strikeDir);
      emitNoiseImpulse(CONFIG.knifeHitNoiseImpulse);
      state.knifeHasHit = true;
      return;
    }
  }

  if (!hit) {
    for (const [, rp] of remotePlayers) {
      tempProjectileCenter.set(rp.mesh.position.x, rp.mesh.position.y + 2.06, rp.mesh.position.z);
      if (testKnifeHitTarget(tempProjectileCenter, 1.4)) {
        if (rp.data.shieldActive) {
          triggerRemoteShieldBlockFeedback(rp, tempProjectileCenter);
          hit = true;
          break;
        }
        player.rotation.y = Math.atan2(strikeDir.x, strikeDir.z);
        sendMoveUpdate();
        mp.emit("hitPlayer", { targetId: rp.data.id, attackType: "knife" });
        triggerKnifeImpact(tempProjectileCenter, strikeDir);
        hit = true;
        break;
      }
    }
  }

  if (hit) {
    sfx.hitSoft.play({ volumeMultiplier: 0.96, playbackRate: randomRange(0.94, 1.04) });
  }
  emitNoiseImpulse(hit ? CONFIG.knifeHitNoiseImpulse : CONFIG.knifeSwingNoiseImpulse);
  state.knifeHasHit = true;
}

function tryKnifeAttack() {
  if (
    state.paused ||
    !controls.isLocked ||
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
    const attackAlpha = 1 - (state.knifeTimer / CONFIG.knifeDuration);
    if (
      !state.knifeHasHit &&
      attackAlpha >= CONFIG.knifeHitStart &&
      attackAlpha <= CONFIG.knifeHitEnd
    ) {
      performKnifeHit();
    }

    state.knifeTimer = Math.max(0, state.knifeTimer - delta);
    if (state.knifeTimer === 0) {
      state.knifeHasHit = false;
    }
  }
}

export function createKnifeHitFX() {
  const geo = new THREE.SphereGeometry(0.07, 4, 3);
  const particles = Array.from({ length: 24 }, () => {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xb84428, transparent: true, opacity: 0, depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat.clone());
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, mat: mesh.material, velocity: new THREE.Vector3(), timer: 0, duration: 0 };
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
  return { particles, flashes, _pi: 0, _fi: 0 };
}

export function triggerKnifeImpact(pos, strikeDir) {
  const fx = knifeHitFX;
  for (let i = 0; i < 7; i += 1) {
    const p = fx.particles[fx._pi % fx.particles.length];
    fx._pi++;
    p.mesh.position.copy(pos);
    p.velocity.set(
      strikeDir.x + (Math.random() - 0.5) * 2.0,
      (Math.random() - 0.5) * 2.0 + 0.4,
      strikeDir.z + (Math.random() - 0.5) * 2.0
    ).normalize().multiplyScalar(randomRange(3.0, 8.0));
    p.duration = randomRange(0.12, 0.26);
    p.timer = p.duration;
    p.mesh.visible = true;
  }
  const fl = fx.flashes[fx._fi % fx.flashes.length];
  fx._fi++;
  fl.mesh.position.copy(pos);
  fl.mesh.scale.setScalar(0.4);
  fl.mat.opacity = 0.85;
  fl.timer = 0.09;
  fl.mesh.visible = true;
}

export function updateKnifeHitFX(delta) {
  const fx = knifeHitFX;
  for (const p of fx.particles) {
    if (!p.mesh.visible) continue;
    p.timer -= delta;
    if (p.timer <= 0) { p.mesh.visible = false; continue; }
    p.velocity.y -= 14 * delta;
    p.mesh.position.addScaledVector(p.velocity, delta);
    const fade = p.timer / p.duration;
    p.mat.opacity = fade * 0.88;
    p.mesh.scale.setScalar(fade * 0.7 + 0.2);
  }
  for (const fl of fx.flashes) {
    if (!fl.mesh.visible) continue;
    fl.timer -= delta;
    if (fl.timer <= 0) { fl.mesh.visible = false; continue; }
    fl.mesh.scale.setScalar(0.4 + (1 - fl.timer / 0.09) * 1.0);
    fl.mat.opacity = 0.85 * (fl.timer / 0.09);
  }
}
