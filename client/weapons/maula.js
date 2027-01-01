// Handheld projectile aim, maula darts in flight, hits and reloading.
import * as THREE from "three";
import { getWorldCollisionHitNormal, raycastWorldCollision } from "../world/collision.js";
import { CONFIG, randomRange } from "../config.js";
import { resolveImpactDamage, segmentHitsSphere } from "./knife.js";
import { getLasgunAimPoint } from "./lasgun.js";
import {
  camera, controls, flight, maulaDustFX, player, raptorWeapons, scene, sfx, shieldedDummies, thumper,
  trainingDummy, worldCollisionMesh,
} from "../main.js";
import { emitNoiseImpulse } from "../worms/noise.js";
import { npcs } from "../missions/npcs.js";
import { bodyCenter } from "../player/player-model.js";
import {
  tempForward, tempKnifeDir, tempKnifeOffset, tempLasgunAimPoint, tempMaulaOrigin,
  tempProjectileCenter, tempProjectileDelta, tempSupportNormal, tempUp,
} from "../scratch.js";
import { cancelHarvest } from "../missions/spice.js";
import { maulaProjectiles, mp, remotePlayers, state } from "../state.js";
import { hitTarget, triggerRemoteShieldBlockFeedback } from "../targets.js";
import { isInsideWorldBounds } from "../world/arrakis/terrain.js";
import { setThumperActive } from "../worms/thumper.js";
import { aimAndGetMuzzle } from "./weapon-pose.js";
import { broadcastWormRadio } from "../worms/worm.js";

const tempMaulaVelocity = new THREE.Vector3();
const tempProjectileStart = new THREE.Vector3();
const tempProjectileEnd = new THREE.Vector3();
export const maulaTrailGeo = new THREE.CylinderGeometry(0.022, 0.003, 1, 4);
export const maulaTrailMat = new THREE.MeshBasicMaterial({
  color: 0x8aaa88, transparent: true, opacity: 0.22, depthWrite: false,
});
const extraTrainingDummies = [];

function getMaulaTotalDarts() {
  return state.maulaReserveAmmo + (state.maulaLoaded ? 1 : 0);
}

export function refillMaulaToFull() {
  const current = getMaulaTotalDarts();
  const missing = Math.max(0, CONFIG.maulaMaxDarts - current);
  if (missing === 0) return 0;
  state.maulaLoaded = true;
  state.maulaReserveAmmo = Math.max(0, CONFIG.maulaMaxDarts - 1);
  state.maulaReloadTimer = 0;
  return missing;
}

export function applyRespawnMaulaLoadout() {
  state.maulaLoaded = true;
  state.maulaReserveAmmo = 0;
  state.maulaReloadTimer = 0;
  state.maulaCooldown = 0;
  player.userData.armState.shotWeapon = null;
}

let maulaDartParts = null;
function getMaulaDartParts() {
  if (maulaDartParts) return maulaDartParts;
  maulaDartParts = {
    shaftGeo: new THREE.CylinderGeometry(0.04, 0.05, 0.9, 6),
    shaftMat: new THREE.MeshStandardMaterial({ color: 0xd8e4dc, roughness: 0.38, metalness: 0.18, flatShading: true }),
    tipGeo: new THREE.ConeGeometry(0.07, 0.22, 6),
    tipMat: new THREE.MeshStandardMaterial({
      color: 0x3d6e2a, emissive: 0x44bb22, emissiveIntensity: 1.1, roughness: 0.6, metalness: 0.0, flatShading: true,
    }),
    finGeo: new THREE.BoxGeometry(0.02, 0.18, 0.12),
    finMat: new THREE.MeshLambertMaterial({ color: 0x7f9186, flatShading: true }),
  };
  return maulaDartParts;
}

// Darts share geometry and materials, so removing one from the scene leaks nothing.
// No per-dart PointLight: adding/removing lights recompiles every lit shader (a hitch per shot).
export function createMaulaProjectileMesh() {
  const parts = getMaulaDartParts();
  const group = new THREE.Group();
  const shaft = new THREE.Mesh(parts.shaftGeo, parts.shaftMat);
  shaft.castShadow = CONFIG.shadowEnabled;
  shaft.receiveShadow = CONFIG.shadowEnabled;
  group.add(shaft);

  const tip = new THREE.Mesh(parts.tipGeo, parts.tipMat);
  tip.position.y = 0.56;
  tip.castShadow = CONFIG.shadowEnabled;
  group.add(tip);

  for (let i = 0; i < 3; i += 1) {
    const fin = new THREE.Mesh(parts.finGeo, parts.finMat);
    const angle = (i / 3) * Math.PI * 2;
    fin.position.set(Math.cos(angle) * 0.05, -0.34, Math.sin(angle) * 0.05);
    fin.rotation.y = angle;
    group.add(fin);
  }

  group.scale.setScalar(1.6);
  return group;
}

function spawnMaulaProjectile(origin, strikeDir) {
  mp.emit("weaponFired", { direction: { x: strikeDir.x, y: strikeDir.y, z: strikeDir.z } });
  const mesh = createMaulaProjectileMesh();
  mesh.position.copy(origin);
  scene.add(mesh);

  tempMaulaVelocity.copy(strikeDir).multiplyScalar(CONFIG.maulaProjectileSpeed);
  tempMaulaVelocity.y += CONFIG.maulaProjectileLift;
  mesh.quaternion.setFromUnitVectors(tempUp, tempMaulaVelocity.clone().normalize());

  const trailMesh = new THREE.Mesh(maulaTrailGeo, maulaTrailMat);
  scene.add(trailMesh);
  maulaProjectiles.push({
    mesh,
    trailMesh,
    velocity: tempMaulaVelocity.clone(),
    age: 0,
    travelDist: 0,
  });
}

export function tryProjectileAttack() {
  if (
    state.paused ||
    !controls.isLocked ||
    state.wormPhase === "devour" ||
    state.wormPhase === "recover" ||
    state.holtzmanDeathTimer > 0 || state.pvpDead
  ) {
    return false;
  }
  const rifle = state.equippedWeapon === "rifle";
  const launcher = state.equippedWeapon === "launcher";
  const dart = state.equippedWeapon === "maula";
  if (launcher && !state.rockets) {
    broadcastWormRadio("Out of rockets · Deposit spice to refill");
    return false;
  }
  if (launcher && performance.now() < state.nextRocketAt) return false;
  if (rifle && !state.rifleAmmo) {
    broadcastWormRadio("Rifle empty · Deposit spice to refill");
    return false;
  }
  if (rifle && performance.now() < state.nextRifleAt) return false;
  if (dart && state.maulaReloadTimer > 0) {
    broadcastWormRadio("Reloading maula dart.");
    return false;
  }
  if (dart && !state.maulaLoaded) {
    broadcastWormRadio("Maula is empty.");
    return false;
  }
  if (dart && state.maulaCooldown > 0) return false;

  cancelHarvest();

  // Face the shot before the arms aim, so the muzzle is where it will be drawn.
  camera.getWorldDirection(tempForward);
  player.rotation.y = Math.atan2(tempForward.x, tempForward.z);

  // Find aim point: terrain/rock from camera ray, then snap to any NPC whose
  // hitbox the ray passes through — so muzzle offset never causes a miss.
  getLasgunAimPoint(tempLasgunAimPoint);
  let aimDist = tempLasgunAimPoint.distanceTo(camera.position);
  const checkNpcAim = (pivot, radius) => {
    pivot.getWorldPosition(tempProjectileCenter);
    const t = tempKnifeOffset.subVectors(tempProjectileCenter, camera.position).dot(tempForward);
    if (t < 0.5 || t >= aimDist) return;
    tempKnifeDir.copy(camera.position).addScaledVector(tempForward, t);
    if (tempKnifeDir.distanceTo(tempProjectileCenter) < radius + 0.3) {
      aimDist = t;
      tempLasgunAimPoint.copy(tempKnifeDir);
    }
  };
  for (const npc of npcs) {
    if (npc.dead) continue;
    checkNpcAim(npc.headDot, npc.headHitRadius);
    checkNpcAim(npc.targetPivot, npc.bodyHitRadius);
  }
  for (const dummy of getAllTrainingDummies()) {
    if (!dummy || dummy.dead) continue;
    checkNpcAim(dummy.headDot, CONFIG.trainingDummyHeadRadius);
    checkNpcAim(dummy.targetPivot, CONFIG.trainingDummyHitRadius);
  }
  if (!dart) {
    for (const dummy of shieldedDummies) {
      if (!dummy.dead) checkNpcAim(dummy.targetPivot, CONFIG.trainingDummyHitRadius);
    }
  }
  for (const [, rp] of remotePlayers) {
    if (rp.dead || rp.data.vehicle) continue;
    bodyCenter(rp.mesh, tempProjectileCenter);
    const tB = tempKnifeOffset.subVectors(tempProjectileCenter, camera.position).dot(tempForward);
    if (tB >= 0.5 && tB < aimDist) {
      tempKnifeDir.copy(camera.position).addScaledVector(tempForward, tB);
      if (tempKnifeDir.distanceTo(tempProjectileCenter) < 1.4 + 0.3) {
        aimDist = tB; tempLasgunAimPoint.copy(tempKnifeDir);
      }
    }
    rp.mesh.userData.headAnchor.getWorldPosition(tempProjectileCenter);
    const tH = tempKnifeOffset.subVectors(tempProjectileCenter, camera.position).dot(tempForward);
    if (tH >= 0.5 && tH < aimDist) {
      tempKnifeDir.copy(camera.position).addScaledVector(tempForward, tH);
      if (tempKnifeDir.distanceTo(tempProjectileCenter) < 0.55 + 0.3) {
        aimDist = tH; tempLasgunAimPoint.copy(tempKnifeDir);
      }
    }
  }
  if (!dart) {
    const hull = flight.hitTest(camera.position, tempLasgunAimPoint);
    const range = hull && !hull.craft.frame.parts ? hull.distance : aimDist;
    const distance = raptorWeapons.ordnance.aimDistance(tempForward, range);
    tempLasgunAimPoint.copy(camera.position).addScaledVector(tempForward, distance ?? range);
  }
  const muzzle = dart ? player.userData.maulaMuzzle
    : player.userData.armState.weapons[state.equippedWeapon].userData.muzzle;
  aimAndGetMuzzle(muzzle, tempLasgunAimPoint, tempMaulaOrigin);
  // Online the server fires from the body, several units behind the barrel.
  // Aim from there too, while keeping the flash on the animated muzzle.
  const origin = !dart && mp.connected
    ? ThopterKit.footOrigin(player.position, player.userData.crouching) : tempMaulaOrigin;
  const strikeDir = tempKnifeDir.subVectors(tempLasgunAimPoint, origin).normalize();
  if (!dart) {
    if (launcher) {
      state.rockets--;
      state.nextRocketAt = performance.now() + state.launcher.interval * 1000;
    } else {
      state.rifleAmmo--;
      state.nextRifleAt = performance.now() + ThopterKit.rifle.interval * 1000 + 25; // a little over the server's own count
    }
    raptorWeapons.ordnance.fireOnFoot(tempMaulaOrigin, strikeDir, launcher ? state.launcher.kind : "rifle");
    emitNoiseImpulse(launcher ? .65 : .25);
    return true;
  }
  spawnMaulaProjectile(tempMaulaOrigin, strikeDir);
  state.maulaLoaded = false;
  state.maulaCooldown = CONFIG.maulaCooldown;
  if (state.maulaReserveAmmo > 0) {
    state.maulaReloadTimer = CONFIG.maulaReloadDuration;
  }
  sfx.maulaFire.play({});
  emitNoiseImpulse(CONFIG.maulaFireNoiseImpulse);
  return true;
}

function hitMaulaProjectileTarget(target, result, headshot = false) {
  const intensity = headshot ? 1.45 : result.isCritical ? 1.2 : 1;
  hitTarget(target, intensity, result.damage, { deathKind: "maula", deathOrigin: player.position });
  if (!target.dead) {
    target.poisonTimer = CONFIG.maulaPoisonDuration;
  }
  const suffix = headshot
    ? `Headshot for ${result.damage}.`
    : result.isCritical
      ? `Critical hit for ${result.damage}.`
      : `Maula hit for ${result.damage}.`;
  broadcastWormRadio(`${suffix} Poison applied.`);
  sfx.hitSoft.play({
    volumeMultiplier: headshot ? 1.05 : 0.84,
    playbackRate: headshot ? 0.92 : randomRange(0.98, 1.08),
  });
  emitNoiseImpulse(CONFIG.maulaImpactNoiseImpulse);
}

export function getAllTrainingDummies() {
  return [trainingDummy, ...extraTrainingDummies].filter(Boolean);
}

export function updateMaulaCombat(delta) {
  if (state.maulaCooldown > 0) {
    state.maulaCooldown = Math.max(0, state.maulaCooldown - delta);
  }
  if (state.maulaReloadTimer > 0) {
    // Cue the slide when the support hand reaches the chamber. Using game
    // time keeps the cue in sync across pause and interrupted reloads.
    const rackAt = CONFIG.maulaReloadDuration * .64;
    const previous = state.maulaReloadTimer;
    state.maulaReloadTimer = Math.max(0, previous - delta);
    if (previous > rackAt && state.maulaReloadTimer <= rackAt) sfx.maulaReload.play();
    if (state.maulaReloadTimer === 0 && state.maulaReserveAmmo > 0) {
      state.maulaLoaded = true;
      state.maulaReserveAmmo = Math.max(0, state.maulaReserveAmmo - 1);
      sfx.maulaReady.play({});
    }
  }

  player.userData.maulaRoot.visible = state.equippedWeapon === "maula";
}

export function updateMaulaProjectiles(delta) {
  for (let i = maulaProjectiles.length - 1; i >= 0; i -= 1) {
    const projectile = maulaProjectiles[i];
    tempProjectileStart.copy(projectile.mesh.position);
    projectile.velocity.y -= CONFIG.maulaProjectileGravity * delta;
    projectile.mesh.position.addScaledVector(projectile.velocity, delta);
    tempProjectileEnd.copy(projectile.mesh.position);
    projectile.age += delta;

    // Rock collision — segment cast from start to end. If a rock is in
    // the path this frame, shorten the segment to the impact point and
    // snap the dart mesh there. Entity checks below run on the shortened
    // segment so an enemy *between* the dart and the rock still wins.
    let rockHit = null;
    if (worldCollisionMesh?.geometry?.boundsTree) {
      tempProjectileDelta.subVectors(tempProjectileEnd, tempProjectileStart);
      const segLen = tempProjectileDelta.length();
      if (segLen > 0.0001) {
        tempProjectileDelta.divideScalar(segLen);
        rockHit = raycastWorldCollision(tempProjectileStart, tempProjectileDelta, segLen, 0);
        if (rockHit) {
          tempProjectileEnd.copy(rockHit.point);
          projectile.mesh.position.copy(rockHit.point);
        }
      }
    }

    if (projectile.velocity.lengthSq() > 0.0001) {
      const velDir = tempProjectileDelta.copy(projectile.velocity).normalize();
      projectile.mesh.quaternion.setFromUnitVectors(tempUp, velDir);
      // Accumulate travel distance so the trail ramps up from zero rather
      // than spawning at full length and clipping through the muzzle.
      projectile.travelDist += projectile.velocity.length() * delta;
      const trailLen = Math.min(3.5, projectile.travelDist);
      projectile.trailMesh.position.copy(projectile.mesh.position)
        .addScaledVector(velDir, -trailLen * 0.5);
      projectile.trailMesh.quaternion.setFromUnitVectors(tempUp, velDir);
      projectile.trailMesh.scale.y = trailLen;
    }

    let hit = false;
    if (thumper.active && segmentHitsSphere(
      tempProjectileStart,
      tempProjectileEnd,
      thumper.group.position,
      CONFIG.knifeThumperHitRadius + CONFIG.maulaProjectileRadius
    )) {
      setThumperActive(false);
      broadcastWormRadio("Maula dart wrecked the thumper.");
      sfx.hitSoft.play({ volumeMultiplier: 0.86, playbackRate: 0.92 });
      emitNoiseImpulse(CONFIG.maulaImpactNoiseImpulse);
      hit = true;
    }

    // A Raptor Scout's hull, which also covers its pilot
    const craftHit = hit ? null : flight.hitTest(tempProjectileStart, tempProjectileEnd, CONFIG.maulaProjectileRadius);
    if (craftHit) {
      flight.strike(craftHit.craft, "maula", CONFIG.maulaImpactDamage);
      sfx.armorHit.play({ volumeMultiplier: 0.5, playbackRate: 0.55 }); // slowed to a low clank; sped up, it clucks
      emitNoiseImpulse(CONFIG.maulaImpactNoiseImpulse);
      hit = true;
    }

    // Remote players first, with the head following the animated stance.
    if (!hit) {
      for (const [, rp] of remotePlayers) {
        bodyCenter(rp.mesh, tempProjectileCenter);
        if (segmentHitsSphere(tempProjectileStart, tempProjectileEnd, tempProjectileCenter, 1.4 + CONFIG.maulaProjectileRadius)) {
          if (rp.data.shieldActive) {
            triggerRemoteShieldBlockFeedback(rp, tempProjectileCenter);
            hit = true;
            break;
          }
          mp.emit("hitPlayer", { targetId: rp.data.id, attackType: "maula" });
          sfx.hitSoft.play({ volumeMultiplier: 0.86, playbackRate: 0.92 });
          emitNoiseImpulse(CONFIG.maulaImpactNoiseImpulse);
          hit = true;
          break;
        }
        rp.mesh.userData.headAnchor.getWorldPosition(tempProjectileCenter);
        if (segmentHitsSphere(tempProjectileStart, tempProjectileEnd, tempProjectileCenter, 0.55 + CONFIG.maulaProjectileRadius)) {
          if (rp.data.shieldActive) {
            triggerRemoteShieldBlockFeedback(rp, tempProjectileCenter);
            hit = true;
            break;
          }
          mp.emit("hitPlayer", { targetId: rp.data.id, attackType: "maula" });
          sfx.hitSoft.play({ volumeMultiplier: 1.05, playbackRate: 0.92 });
          emitNoiseImpulse(CONFIG.maulaImpactNoiseImpulse);
          hit = true;
          break;
        }
      }
    }

    if (!hit) {
      for (const dummy of getAllTrainingDummies()) {
        if (!dummy || dummy.dead) continue;
        dummy.headDot.getWorldPosition(tempProjectileCenter);
        if (segmentHitsSphere(
          tempProjectileStart,
          tempProjectileEnd,
          tempProjectileCenter,
          CONFIG.trainingDummyHeadRadius + CONFIG.maulaProjectileRadius
        )) {
          hitMaulaProjectileTarget(dummy, resolveImpactDamage(CONFIG.maulaImpactDamage, { headshot: true }), true);
          hit = true;
          break;
        }
        dummy.targetPivot.getWorldPosition(tempProjectileCenter);
        if (segmentHitsSphere(
          tempProjectileStart,
          tempProjectileEnd,
          tempProjectileCenter,
          CONFIG.trainingDummyHitRadius + CONFIG.maulaProjectileRadius
        )) {
          hitMaulaProjectileTarget(dummy, resolveImpactDamage(CONFIG.maulaImpactDamage));
          hit = true;
          break;
        }
      }
    }

    if (!hit) {
      for (const sd of shieldedDummies) {
        if (!sd || sd.dead) continue;
        sd.headDot.getWorldPosition(tempProjectileCenter);
        if (segmentHitsSphere(
          tempProjectileStart,
          tempProjectileEnd,
          tempProjectileCenter,
          CONFIG.trainingDummyHeadRadius + CONFIG.maulaProjectileRadius
        )) {
          sd.shieldHitFlash = Math.max(sd.shieldHitFlash ?? 0, 1.0);
          sfx.shieldToggle.play({ volumeMultiplier: 1.0, playbackRate: 1.2 });
          hit = true;
          break;
        }
        sd.targetPivot.getWorldPosition(tempProjectileCenter);
        if (segmentHitsSphere(
          tempProjectileStart,
          tempProjectileEnd,
          tempProjectileCenter,
          CONFIG.trainingDummyHitRadius + CONFIG.maulaProjectileRadius
        )) {
          sd.shieldHitFlash = Math.max(sd.shieldHitFlash ?? 0, 1.0);
          sfx.shieldToggle.play({ volumeMultiplier: 1.0, playbackRate: 1.2 });
          hit = true;
          break;
        }
      }
    }

    if (!hit) {
      for (const npc of npcs) {
        if (npc.dead) continue;
        npc.headDot.getWorldPosition(tempProjectileCenter);
        if (segmentHitsSphere(tempProjectileStart, tempProjectileEnd, tempProjectileCenter, npc.headHitRadius + CONFIG.maulaProjectileRadius)) {
          if (npc.shieldActive) {
            npc.shieldHitFlash = Math.max(npc.shieldHitFlash ?? 0, 1.0);
            sfx.shieldToggle.play({ volumeMultiplier: 1.0, playbackRate: 1.2 });
            hit = true;
            break;
          }
          const result = resolveImpactDamage(CONFIG.maulaImpactDamage, { headshot: true });
          hitTarget(npc, 1.45, result.damage, { headshot: true, deathKind: "maula", deathOrigin: player.position });
          if (!npc.dead) npc.poisonTimer = CONFIG.maulaPoisonDuration;
          broadcastWormRadio(`Maula headshot for ${result.damage}. Poison applied.`);
          sfx.hitSoft.play({ volumeMultiplier: 1.05, playbackRate: 0.92 });
          emitNoiseImpulse(CONFIG.maulaImpactNoiseImpulse);
          hit = true;
          break;
        }
        npc.targetPivot.getWorldPosition(tempProjectileCenter);
        if (segmentHitsSphere(tempProjectileStart, tempProjectileEnd, tempProjectileCenter, npc.bodyHitRadius + CONFIG.maulaProjectileRadius)) {
          if (npc.shieldActive) {
            npc.shieldHitFlash = Math.max(npc.shieldHitFlash ?? 0, 1.0);
            sfx.shieldToggle.play({ volumeMultiplier: 1.0, playbackRate: 1.2 });
            hit = true;
            break;
          }
          const result = resolveImpactDamage(CONFIG.maulaImpactDamage);
          hitTarget(npc, result.isCritical ? 1.2 : 1, result.damage, { deathKind: "maula", deathOrigin: player.position });
          if (!npc.dead) npc.poisonTimer = CONFIG.maulaPoisonDuration;
          broadcastWormRadio(`Maula hit for ${result.damage}. Poison applied.`);
          sfx.hitSoft.play({ volumeMultiplier: 0.86, playbackRate: randomRange(0.98, 1.08) });
          emitNoiseImpulse(CONFIG.maulaImpactNoiseImpulse);
          hit = true;
          break;
        }
      }
    }

    // Rock impact wins if no entity claimed the dart this frame
    if (!hit && rockHit) {
      const hitNormal = getWorldCollisionHitNormal(rockHit, tempSupportNormal);
      triggerMaulaDustPuff(rockHit.point, hitNormal);
      sfx.maulaImpact.play({ volumeMultiplier: randomRange(0.7, 1.0) });
      emitNoiseImpulse(CONFIG.maulaImpactNoiseImpulse);
      hit = true;
    }

    const outOfBounds = !isInsideWorldBounds(projectile.mesh.position.x, projectile.mesh.position.z, 4);
    if (hit || projectile.age >= CONFIG.maulaProjectileLifetime || outOfBounds) {
      scene.remove(projectile.mesh);
      scene.remove(projectile.trailMesh);
      maulaProjectiles.splice(i, 1);
    }
  }
}

export function createMaulaDustFX() {
  const dustGeo = new THREE.SphereGeometry(0.09, 4, 3);
  const particles = Array.from({ length: 20 }, () => {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xc4a96e, transparent: true, opacity: 0, depthWrite: false,
    });
    const mesh = new THREE.Mesh(dustGeo, mat.clone());
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, mat: mesh.material, velocity: new THREE.Vector3(), timer: 0, duration: 0 };
  });
  const flashGeo = new THREE.CircleGeometry(0.22, 8);
  const flashes = Array.from({ length: 4 }, () => {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xe8d4a0, transparent: true, opacity: 0,
      depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh(flashGeo, mat);
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, mat, timer: 0 };
  });
  const Z_AXIS = new THREE.Vector3(0, 0, 1);
  const tempQ = new THREE.Quaternion();
  return { particles, flashes, Z_AXIS, tempQ, _pi: 0, _fi: 0 };
}

export function triggerMaulaDustPuff(pos, normal) {
  const fx = maulaDustFX;
  fx.tempQ.setFromUnitVectors(fx.Z_AXIS, normal);
  for (let i = 0; i < 5; i += 1) {
    const p = fx.particles[fx._pi % fx.particles.length];
    fx._pi++;
    p.mesh.position.copy(pos).addScaledVector(normal, 0.05);
    p.velocity.set(
      normal.x + (Math.random() - 0.5) * 1.6,
      normal.y + (Math.random() - 0.5) * 1.6 + 0.5,
      normal.z + (Math.random() - 0.5) * 1.6
    ).normalize().multiplyScalar(randomRange(1.0, 3.2));
    p.duration = randomRange(0.28, 0.5);
    p.timer = p.duration;
    p.mat.opacity = randomRange(0.5, 0.8);
    p.mesh.scale.setScalar(randomRange(0.6, 1.5));
    p.mesh.visible = true;
  }
  const fl = fx.flashes[fx._fi % fx.flashes.length];
  fx._fi++;
  fl.mesh.position.copy(pos).addScaledVector(normal, 0.03);
  fl.mesh.quaternion.copy(fx.tempQ);
  fl.mesh.scale.setScalar(0.08);
  fl.mat.opacity = 0.88;
  fl.timer = 0.1;
  fl.mesh.visible = true;
}

export function updateMaulaDustFX(delta) {
  const fx = maulaDustFX;
  for (const p of fx.particles) {
    if (!p.mesh.visible) continue;
    p.timer -= delta;
    if (p.timer <= 0) { p.mesh.visible = false; continue; }
    p.velocity.y -= 5 * delta;
    p.mesh.position.addScaledVector(p.velocity, delta);
    const fade = p.timer / p.duration;
    p.mat.opacity = fade * 0.68;
    p.mesh.scale.setScalar(fade * 0.6 + 0.4);
  }
  for (const fl of fx.flashes) {
    if (!fl.mesh.visible) continue;
    fl.timer -= delta;
    if (fl.timer <= 0) { fl.mesh.visible = false; continue; }
    const t = 1 - (fl.timer / 0.1);
    fl.mesh.scale.setScalar(0.08 + t * 0.5);
    fl.mat.opacity = 0.88 * (fl.timer / 0.1);
  }
}
