// Computer-controlled desert walkers.
import * as THREE from "three";
import { clearPath, intersectWorldCapsule } from "../world/collision.js";
import { CONFIG } from "../config.js";
import { bodyCenter } from "../player/player-model.js";
import { tempCapsuleHit, tempPlayerCapsule } from "../scratch.js";
import { spawnDroppedSpice } from "./spice.js";
import { mp, state } from "../state.js";
import { concealed } from "../player/sand-cloak.js";
import { hitTarget, resetDamageableTargetState } from "../weapons/targets.js";
import { samplePlayerGroundHeight } from "../world/arrakis/terrain.js";
import { broadcastWormRadio } from "../worms/worm.js";

export const npcs = [];

let camera, createPlayer, flight, player, scene;

export function configureNpcs(dependencies) {
  ({ camera, createPlayer, flight, player, scene } = dependencies);
}

function suitMaterials(root) {
  const materials = new Set();
  root.traverse(child => {
    const mat = child.material;
    if (mat?.emissive && !mat.emissive.getHex() && !mat.transparent) materials.add(mat);
  });
  return [...materials];
}

function outfitTrainingEnemy(root) {
  // Map original player hex colours to the training enemy colours.
  const RECOLOR = new Map([
    [0x3a2f25, 0x12202e], // undersuit: brown → deep navy
    [0x7e6a53, 0x1b3a55], // cloth: tan → blue-grey
    [0x998468, 0x2a5878], // armor: sand → steel blue  (captured for hit flash)
    [0x5e4a36, 0x0d2236], // trim: dark brown → dark navy
    [0x9dd7e8, 0x00ffcc], // visor: pale blue → bright teal
  ]);
  let armorMat = null;
  const flashMats = []; // every body material that should flash red on hit
  root.traverse((child) => {
    if (!child.isMesh || !child.material) return;
    const mat = child.material;
    if (!mat.color) return;
    const hex = mat.color.getHex();
    if (RECOLOR.has(hex)) {
      mat.color.setHex(RECOLOR.get(hex));
      flashMats.push(mat);
      if (hex === 0x998468) armorMat = mat; // steel-blue chest/pack
    }
    // Brighten visor emissive to teal
    if (hex === 0x9dd7e8 && mat.emissive) mat.emissive.setHex(0x006655);
  });
  if (!armorMat) armorMat = new THREE.MeshStandardMaterial({ color: 0x2a5878, flatShading: true });

  // Mohawk — 4 orange cones along the head ridge (front-to-back)
  const mohawkMat = new THREE.MeshStandardMaterial({
    color: 0xff5500, emissive: 0xff2200, emissiveIntensity: 0.4, roughness: 0.35, flatShading: true,
  });
  for (let i = 0; i < 4; i++) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.42, 5), mohawkMat);
    spike.castShadow = CONFIG.shadowEnabled;
    spike.position.set(0, 4.72, -0.22 + i * 0.16);
    root.add(spike);
    root.userData.head.attach(spike); // the crest turns and falls with the head
  }

  // Spice cargo always visible + glowing on NPC
  if (root.userData.spiceCargoMesh) {
    root.userData.spiceCargoMesh.visible = true;
    root.userData.spiceGlowMesh.visible = true;
    root.userData.spiceCargoMat.emissiveIntensity = 0.8;
    root.userData.spiceGlowMat.opacity = 0.15;
  }

  return { armorMat, mohawkMat, flashMats };
}

// ── NPC System ─────────────────────────────────────────────────────────────
export function createNpc(spawnX, spawnZ, opts = {}) {
  const groundY = samplePlayerGroundHeight(spawnX, spawnZ);

  // Fremen wear the ordinary stillsuit. Only training enemies carry glowing spice.
  const root = createPlayer();
  root.position.set(spawnX, groundY, spawnZ);
  root.rotation.y = Math.random() * Math.PI * 2;
  scene.add(root);

  const { armorMat, mohawkMat, flashMats } = opts.fremen
    ? { flashMats: suitMaterials(root) }
    : outfitTrainingEnemy(root);

  let shieldSphere = null;
  if (opts.hasShield) {
    shieldSphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.28, 14, 12),
      new THREE.MeshStandardMaterial({
        color: 0x8fe1ff,
        emissive: 0x5fc8ff,
        emissiveIntensity: 0.85,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    shieldSphere.position.y = 3.9;
    shieldSphere.renderOrder = 6;
    root.add(shieldSphere);
  }

  // Floating health bar (billboarded each frame)
  const healthBarGroup = new THREE.Group();
  healthBarGroup.position.set(0, 4.7, 0);
  healthBarGroup.add(new THREE.Mesh(
    new THREE.PlaneGeometry(2.2, 0.32),
    new THREE.MeshBasicMaterial({ color: 0x1a1a1a, depthWrite: false, transparent: true, opacity: 0.72 })
  ));
  const hpFill = new THREE.Mesh(
    new THREE.PlaneGeometry(2.0, 0.22),
    new THREE.MeshBasicMaterial({ color: 0x44cc44, depthWrite: false })
  );
  hpFill.position.z = 0.01;
  healthBarGroup.add(hpFill);
  root.add(healthBarGroup);
  healthBarGroup.visible = false; // replaced by HUD hit-marker + damage numbers

  // Hit detection nodes — same positions as training dummy expects
  const targetPivot = new THREE.Group();
  targetPivot.position.y = 2.0;
  root.add(targetPivot);

  const headDot = new THREE.Object3D();
  headDot.position.y = 4.1;
  root.add(headDot);

  const spawnPos = new THREE.Vector3(spawnX, groundY, spawnZ);
  const patrol = opts.patrol
    ? {
        type: opts.patrol.type === "circle" ? "circle" : "line",
        dirX: Number(opts.patrol.dirX) || 1,
        dirZ: Number(opts.patrol.dirZ) || 0,
        range: Math.max(2, Number(opts.patrol.range) || 8),
        radius: Math.max(2, Number(opts.patrol.radius) || 8),
        speed: Math.max(0.1, Number(opts.patrol.speed) || 0.8),
        origin: spawnPos.clone(),
      }
    : null;
  const npc = {
    root, group: root,
    targetPivot, headDot,
    healthBarGroup, hpFill,
    cargoMat: root.userData.spiceCargoMat,
    glowMat:  root.userData.spiceGlowMat,
    armorMat, mohawkMat, flashMats,
    health: 100, maxHealth: 100,
    dead: false, respawnTimer: 0, deadFallTimer: 0, hitFlash: 0, wobble: 0, poisonTimer: 0,
    deathKind: null, deathOrigin: null, deathScorch: null, deathSpinSeed: 0,
    respawnDelay: CONFIG.npcRespawnDelay,
    colliderRadius: 0.5,
    colliderHeight: 2.2,
    bodyHitRadius: 1.4,
    headHitRadius: 0.55,
    spawnPos, phaseOffset: Math.random() * Math.PI * 2,
    patrol,
    alertUntil: 0,
    onHit: () => alertNpc(npc, "hit"),
    hasShield: !!opts.hasShield,
    shieldCharge: opts.hasShield ? 1 : 0,
    shieldLastHitAt: -Infinity,
    shieldActive: !!opts.hasShield,
    shieldSphere,
    shieldHitFlash: 0,
  };
  if (opts.fremen) {
    // The mission owns their lifetime. They never respawn as training enemies.
    npc.respawnDelay = Infinity;
    return npc;
  }
  npc.onKill = ({ deathKind } = {}) => {
    if (deathKind === "atomic") {
      broadcastWormRadio("Enemy atomized — nothing left but glass.");
      return;
    }
    if (deathKind === "worm") {
      broadcastWormRadio("Worm swallowed the enemy.");
      return;
    }
    if (!mp.connected) {
      spawnDroppedSpice(npc.root.position.x, npc.root.position.z, 1);
      broadcastWormRadio("Enemy slain — recover the melange!");
    } else {
      broadcastWormRadio("Training enemy defeated.");
    }
  };
  return npc;
}

function applyNpcRespawn(npc, x, y, z) {
  npc.alertUntil = 0;
  npc.root.position.set(x, y, z);
  npc.root.rotation.set(0, Math.random() * Math.PI * 2, 0);
  npc.spawnPos.set(x, y, z);
  resetDamageableTargetState(npc, { showCargo: true });
}

function respawnNpcAtRandom(npc) {
  if (npc.patrol?.origin) {
    const ox = npc.patrol.origin.x;
    const oz = npc.patrol.origin.z;
    applyNpcRespawn(npc, ox, samplePlayerGroundHeight(ox, oz), oz);
    return;
  }

  // Try up to 12 candidate spots; reject any that intersect rock geometry
  const radius = npc.colliderRadius ?? 0.5;
  const height = npc.colliderHeight ?? 2.2;
  let nx = 0, nz = 0, ny = 0;
  for (let attempt = 0; attempt < 12; attempt++) {
    const angle = Math.random() * Math.PI * 2;
    const dist = 25 + Math.random() * 60;
    nx = CONFIG.playerStart.x + Math.cos(angle) * dist;
    nz = CONFIG.playerStart.z + Math.sin(angle) * dist;
    ny = samplePlayerGroundHeight(nx, nz);

    // Build a test capsule at this candidate ground position
    tempPlayerCapsule.radius = radius;
    tempPlayerCapsule.start.set(nx, ny + radius, nz);
    tempPlayerCapsule.end.set(nx, ny + Math.max(radius, height - radius), nz);
    if (!intersectWorldCapsule(tempPlayerCapsule, tempCapsuleHit)) break;
  }

  applyNpcRespawn(npc, nx, ny, nz);
}

function updateNpcPatrol(npc) {
  if (!npc.patrol) return;

  const patrolTime = state.elapsed * npc.patrol.speed + npc.phaseOffset;
  let nextX = npc.patrol.origin.x;
  let nextZ = npc.patrol.origin.z;
  let faceX, faceZ;

  if (npc.patrol.type === "circle") {
    const angle = patrolTime;
    nextX += Math.cos(angle) * npc.patrol.radius;
    nextZ += Math.sin(angle) * npc.patrol.radius;
    faceX = -Math.sin(angle);
    faceZ = Math.cos(angle);
  } else {
    const dir = Math.hypot(npc.patrol.dirX, npc.patrol.dirZ) || 1;
    const axisX = npc.patrol.dirX / dir;
    const axisZ = npc.patrol.dirZ / dir;
    const offset = Math.sin(patrolTime) * npc.patrol.range;
    nextX += axisX * offset;
    nextZ += axisZ * offset;
    const travelSign = Math.cos(patrolTime) >= 0 ? 1 : -1;
    faceX = axisX * travelSign;
    faceZ = axisZ * travelSign;
  }

  const nextY = samplePlayerGroundHeight(nextX, nextZ);
  npc.root.position.x = nextX;
  npc.root.position.z = nextZ;
  npc.root.position.y = nextY;
  npc.spawnPos.set(nextX, nextY, nextZ);
  if ((faceX * faceX) + (faceZ * faceZ) > 0.0001) {
    npc.root.rotation.y = Math.atan2(faceX, faceZ);
  }
}

function alertNpc(npc, cause) {
  npc.alertUntil = state.elapsed + CONFIG.npcAlertSeconds;
  npc.onAlert?.(cause);
}

// Characters face local +Z. Positive is in front, negative is behind.
export function npcFacingPlayer(npc) {
  const { position, rotation } = npc.root;
  const x = player.position.x - position.x, z = player.position.z - position.z;
  return (x * Math.sin(rotation.y) + z * Math.cos(rotation.y)) / Math.max(.001, Math.hypot(x, z));
}

const eyes = new THREE.Vector3(), torso = new THREE.Vector3();
export function npcSpotsPlayer(npc) {
  return !concealed(player.userData, npc.root.position.distanceTo(player.position)) && npcClearView(npc);
}

export function npcClearView(npc) {
  eyes.copy(npc.root.position).y += npc.headDot.position.y;
  return clearPath(eyes, bodyCenter(player, torso)) && (!npc.onAlert || !flight.hitTest(eyes, torso));
}

function updateAwareness(npc) {
  if (npc.shieldHitFlash > 0) alertNpc(npc);
  if (state.pvpDead || state.playerHealth <= 0) return;
  const distance = npc.root.position.distanceTo(player.position);
  if (distance > CONFIG.npcSightRange) return;
  // Loud actions register immediately, footsteps use the existing smoothed noise.
  const noise = Math.max(state.noiseImpulse, state.noiseLevel);
  const heard = noise >= .15 && distance <= 4 + 32 * noise;
  // A 120-degree view for first contact. Once engaged, keep track of a
  // nearby opponent even if they circle behind, until they break contact.
  const close = npc.alertUntil > state.elapsed && distance <= 10;
  if ((close || npcFacingPlayer(npc) >= .5) && npcSpotsPlayer(npc)) alertNpc(npc, "sight");
  else if (heard) alertNpc(npc, "sound");
}

export function updateNpcs(delta) {
  for (const npc of npcs) {
    npc.hitFlash = Math.max(0, npc.hitFlash - delta * 1.8);
    npc.wobble = Math.max(0, npc.wobble - delta * 2.4);
    npc.shieldHitFlash = Math.max(0, (npc.shieldHitFlash || 0) - (delta * 3.0));

    if (npc.dead) {
      for (const mat of npc.flashMats) mat.emissiveIntensity = npc.hitFlash * 1.6; // death.js moves the body
      npc.respawnTimer = Math.max(0, npc.respawnTimer - delta);
      if (npc.respawnTimer <= 0) respawnNpcAtRandom(npc);
      continue;
    }

    updateNpcPatrol(npc);
    updateAwareness(npc);

    // Poison damage tick
    if (npc.poisonTimer > 0) {
      npc.poisonTimer = Math.max(0, npc.poisonTimer - delta);
      hitTarget(npc, 0, CONFIG.maulaPoisonDamagePerSecond * delta, { continuous: true, poison: true });
    }

    // Whole-body hit flash + poison green tint
    const flash = npc.hitFlash;
    const poisonStrength = THREE.MathUtils.clamp(npc.poisonTimer / CONFIG.maulaPoisonDuration, 0, 1);
    const poisonPulse = poisonStrength > 0 ? (0.5 + Math.sin(state.elapsed * 6) * 0.5) * poisonStrength : 0;
    for (const mat of npc.flashMats) {
      mat.emissive.setRGB(
        flash + poisonStrength * 0.05,
        flash * 0.1 + poisonPulse * 0.5,
        poisonPulse * 0.12
      );
      mat.emissiveIntensity = flash * 1.6 + poisonPulse * 0.5;
    }

    // Hit shake — high-frequency Z-axis wobble that decays out
    npc.root.rotation.z = Math.sin(state.elapsed * 38) * npc.wobble * 0.18;

    // Cargo glow pulse
    const pulse = Math.sin(state.elapsed * 2.8 + npc.phaseOffset) * 0.5 + 0.5;
    if (npc.cargoMat) npc.cargoMat.emissiveIntensity = 0.5 + pulse * 0.6;
    if (npc.glowMat)  npc.glowMat.opacity = 0.07 + pulse * 0.12;

    if (npc.hasShield && npc.shieldCharge < 1 && state.elapsed - (npc.shieldLastHitAt ?? -Infinity) >= 5.0) {
      npc.shieldCharge = Math.min(1, npc.shieldCharge + delta * CONFIG.shieldRechargeRate * 1.6);
      if (!npc.shieldActive && npc.shieldCharge >= 0.35) {
        npc.shieldActive = true;
      }
    }
    if (npc.shieldSphere) {
      const hitGlow = npc.shieldHitFlash || 0;
      npc.shieldSphere.visible = npc.shieldActive;
      npc.shieldSphere.material.opacity = 0.24 + pulse * 0.1 + hitGlow * 0.45;
      npc.shieldSphere.material.emissiveIntensity = 0.75 + pulse * 0.2 + hitGlow * 1.1;
      const s = 1.02 + pulse * 0.03 + hitGlow * 0.16;
      npc.shieldSphere.scale.setScalar(s);
    }

    // Health bar billboard + colour update
    npc.healthBarGroup.quaternion.copy(camera.quaternion);
    const hp = npc.health / npc.maxHealth;
    npc.hpFill.scale.x = Math.max(0.001, hp);
    npc.hpFill.position.x = -(1 - Math.max(0.001, hp)) * 1.0;
    npc.hpFill.material.color.setHSL(hp * 0.33, 0.9, 0.42);
  }
}
