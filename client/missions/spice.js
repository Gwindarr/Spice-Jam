// Spice patches, plume eruptions, harvesting, banking and dropped spice.
import * as THREE from "three";
import { CONFIG, OPERATION, randomRange } from "../config.js";
import { refillMaulaToFull } from "../weapons/maula.js";
import { emitNoiseHotspot, emitNoiseImpulse } from "../worms/noise.js";
import { mulberry32 } from "../world/seed.js";
import { createBankLabel, createHintLabel } from "../world/arrakis/signs.js";
import { glider, keyState, mp, state, ui, wormRide } from "../state.js";
import { getSurfaceType, sampleGroundHeight, samplePlayerGroundHeight } from "../world/arrakis/terrain.js";
import { broadcastWormRadio } from "../worms/worm.js";

// Must be initialized before createSpiceObjective so the initial plume event can fire
var plumeEventState = { active: false, elapsed: 0, burstRing: null, dustPuffs: [], coreNode: null };
export const droppedSpicePickups = [];

let camera, controls, flight, getOfflineTeam, getSpiceDepots, homeDepot, mapSeed, player, rng, rockPatches, scene, sfx, terrain;
let spiceObjective;

export function configureSpice(dependencies) {
  ({
    camera, controls, flight, getOfflineTeam, getSpiceDepots, homeDepot, mapSeed, player, rng, rockPatches, scene, sfx, terrain,
  } = dependencies);
}

function createSpicePatchGeometry(worldX, worldZ, radius, segments, seed, baseY, heightOffset, edgeWarp) {
  const geometry = new THREE.CircleGeometry(radius, segments);
  geometry.rotateX(-Math.PI / 2);

  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i += 1) {
    let localX = positions.getX(i);
    let localZ = positions.getZ(i);
    const localRadius = Math.hypot(localX, localZ);

    if (localRadius > 0.001) {
      const angle = Math.atan2(localZ, localX);
      const edge = localRadius / radius;
      const warp = 1
        + (edgeWarp * edge * (
          (0.42 * Math.sin((angle * 2.6) + seed))
          + (0.24 * Math.cos((angle * 4.9) - (seed * 1.4)))
          + (0.12 * Math.sin((angle * 7.3) + (seed * 0.8)))
        ));

      localX *= warp;
      localZ *= warp;
    }

    const worldY = sampleGroundHeight(worldX + localX, worldZ + localZ);
    const ripple = (
      0.028 * Math.sin((localX * 0.46) + (seed * 3.1))
      + 0.02 * Math.cos((localZ * 0.37) - (seed * 4.7))
    );

    positions.setX(i, localX);
    positions.setY(i, (worldY - baseY) + heightOffset + ripple);
    positions.setZ(i, localZ);
  }

  positions.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

export function setSpiceNodeActive(node, active, respawnTimer = null) {
  node.active = active;
  node.group.visible = active;
  if (!active) {
    node.decayTimer = -1;
    node.respawnTimer = Number.isFinite(respawnTimer)
      ? Math.max(0, respawnTimer)
      : CONFIG.spiceRespawnDuration;
  } else {
    node.respawnTimer = 0;
  }
  if (!active && state.harvestNode === node) {
    state.harvestNode = null;
    state.harvestTimer = 0;
  }
}

export function cancelHarvest(notify = true) {
  if (notify && state.harvestNode) mp.emit("cancelHarvest");
  state.harvestNode = null;
  state.harvestTimer = 0;
}

export function setSpiceCargoVisual(actorRoot, carrying) {
  const ud = actorRoot?.userData;
  if (!ud?.spiceCargoMesh) return;
  ud.spiceCargoMesh.visible = carrying;
  if (ud.spiceGlowMesh) ud.spiceGlowMesh.visible = carrying;
  if (carrying) {
    if (ud.spiceCargoMat) ud.spiceCargoMat.emissiveIntensity = 0.85;
    if (ud.spiceGlowMat) ud.spiceGlowMat.opacity = 0.12;
  } else {
    if (ud.spiceCargoMat) ud.spiceCargoMat.emissiveIntensity = 0;
    if (ud.spiceGlowMat) ud.spiceGlowMat.opacity = 0;
  }
}

export function applyNetworkSpiceNodeState(serverNode) {
  if (!serverNode) return;
  const local = spiceObjective.nodes[serverNode.id];
  if (!local) return;
  const wasActive = local.active;
  const prevRespawnCount = local.respawnCount;
  const nextRespawnCount = Math.max(0, Math.floor(Number(serverNode.respawnCount) || 0));

  const nextType = serverNode.type === "plume" ? "plume" : "small";
  const nextTotalYield = Math.max(0, Math.floor(Number(serverNode.totalYield) || 0));
  const nextRemaining = Math.max(0, Math.floor(Number(serverNode.remaining) || 0));
  const nextRespawnTimer = Math.max(0, Number(serverNode.respawnTimer) || 0);

  local.respawnCount = nextRespawnCount;

  if (local.type !== nextType) {
    local.type = nextType;
    if (typeof spiceObjective.refreshNodeVisual === "function") {
      spiceObjective.refreshNodeVisual(local);
    }
  }
  if (nextTotalYield > 0) {
    local.totalYield = nextTotalYield;
  }
  local.remaining = nextRemaining;
  local.decayTimer = -1;

  // Apply authoritative placement before yield; visual rebuilding must not overwrite yield.
  if (Number.isFinite(serverNode.x) && Number.isFinite(serverNode.z)) {
    local.x = serverNode.x;
    local.z = serverNode.z;
    local.group.position.set(local.x, sampleGroundHeight(local.x, local.z), local.z);
    spiceObjective.refreshNodeVisual(local);
  }
  local.totalYield = nextTotalYield;
  local.remaining = nextRemaining;

  if (serverNode.active) {
    setSpiceNodeActive(local, true, 0);
  } else {
    setSpiceNodeActive(local, false, nextRespawnTimer);
  }

  if (mp.connected && serverNode.active && nextType === "plume" && (!wasActive || nextRespawnCount > prevRespawnCount)) {
    triggerSpicePlumeEvent(local);
  }
}

function getSpicePrompt(canHarvest, nearDepot = false) {
  if (state.wormPhase === "devour" || state.wormPhase === "recover") {
    return "The worm has you. Spice is lost.";
  }
  if (state.maulaReloadTimer > 0 && canHarvest && state.equippedWeapon === "maula") {
    return "Reloading maula. You cannot harvest yet.";
  }
  if (state.harvestNode) {
    const progress = THREE.MathUtils.clamp(state.harvestTimer / CONFIG.spiceHarvestDuration, 0, 1);
    return `Harvesting spice patch: ${Math.round(progress * 100)}%`;
  }
  if (state.spiceCarry > 0 && nearDepot) return "Press E at your bank to deposit spice.";
  if (state.spiceCarry <= 0 && nearDepot) return "Bring harvested spice here to score.";
  if (state.spiceCarry >= CONFIG.spiceMaxCarry) return "Bag full — return to your bank.";
  if (canHarvest) return "Stand in the spice patch and hold E to harvest.";
  if (state.spiceCarry > 0) return "Return to your glowing bank to deposit.";
  return "Leave rock and find a spice patch in the open sand.";
}

export function isNearDepot(depot = homeDepot()) {
  return Math.hypot(player.position.x - depot.worldPos.x, player.position.z - depot.worldPos.z) <= depot.depositRadius;
}

export function showCargoDelivery(amount, bonus = 0) {
  state.depositToastTimer = 3;
  state.depositToastMessage = "Cargo delivered · " + amount + " spice banked" + (bonus ? " · First plume +" + bonus : "");
  ui.depositToast.classList.remove("show");
  homeDepot().triggerDeposit();
}

export function loadSoloCargo(craft) {
  ThopterKit.load(craft, state);
  if (!craft.cargo) return;
  const team = getOfflineTeam() || "fremen";
  const pad = ThopterKit.padAt(player.position, flight.pads, team);
  if (!pad && !(OPERATION && team === "harkonnen" && flight.workshop)) return;
  state.spiceScore += craft.cargo;
  showCargoDelivery(craft.cargo);
  craft.cargo = craft.plumeCargo = 0;
}

export function spillSoloCargo(craft) {
  if (!craft.cargo) return;
  spawnDroppedSpice(craft.x, craft.z, craft.cargo);
  craft.cargo = craft.plumeCargo = 0;
}

export function updateSpiceObjective(delta) {
  const pulseTime = state.elapsed * 1.8;
  const horizontalSpeed = Math.hypot(player.userData.velocity.x, player.userData.velocity.z);
  // Deposit spice at the sietch depot — E key while in range
  const depot = homeDepot();
  const nearDepot = isNearDepot(depot);
  state.nearDepot = nearDepot;
  const ePressed = (keyState.KeyE || state.depositQueued) && !state.paused && controls.isLocked
    && !wormRide.active && !glider.active && !flight.piloting;
  state.depositQueued = false;
  if (nearDepot && state.spiceCarry > 0 && state.wormPhase !== "devour" && ePressed && !state.depositKeyConsumed) {
    state.depositKeyConsumed = true;
    if (mp.connected) {
      mp.emit("spiceDeposited");
    } else {
      const depositAmount = state.spiceCarry;
      state.spiceScore += depositAmount;
      state.spiceCarry = 0;
      state.playerHealth = CONFIG.playerMaxHealth;
      state.playerPoisonTimer = 0;
      state.rifleAmmo = CONFIG.rifleCapacity;
      state.rockets = state.launcher.capacity;
      const maulaRefillCount = refillMaulaToFull();
      state.depositToastTimer = 2.8;
      state.depositToastMessage = maulaRefillCount > 0
        ? `Spice deposited  ✦  Bank: ${state.spiceScore}  ✦  Darts refilled`
        : `Spice deposited  ✦  Bank: ${state.spiceScore}`;
      ui.depositToast.classList.remove("show");
      depot.triggerDeposit();
    }
  }
  if (!keyState.KeyE) state.depositKeyConsumed = false;

  // Spice cargo glow
  const carrying = state.spiceCarry > 0;
  const cargoMesh = player.userData.spiceCargoMesh;
  if (cargoMesh) {
    setSpiceCargoVisual(player, carrying);
    if (carrying) {
      const pulse = 0.5 + 0.5 * Math.sin(state.elapsed * 3.8);
      player.userData.spiceCargoMat.emissiveIntensity = 0.7 + pulse * 0.8;
      player.userData.spiceGlowMat.opacity = 0.07 + pulse * 0.13;
    }
  }

  for (const each of Object.values(getSpiceDepots())) {
    each.update(delta, state.elapsed, each === depot && state.spiceCarry > 0, each === depot && nearDepot);
  }
  if (state.depositToastTimer > 0) {
    state.depositToastTimer -= delta;
    if (state.depositToastTimer <= 0) {
      ui.depositToast.classList.remove("show");
    } else if (!ui.depositToast.classList.contains("show")) {
      ui.depositToast.textContent = state.depositToastMessage
        || `Spice deposited  ✦  Bank: ${state.spiceScore}`;
      ui.depositToast.classList.add("show");
    }
  }

  if (state.damageFlashTimer > 0) {
    state.damageFlashTimer = Math.max(0, state.damageFlashTimer - delta);
    const flashOpacity = THREE.MathUtils.clamp(state.damageFlashTimer * 1.9, 0, 0.5);
    ui.damageFlash.style.opacity = flashOpacity.toFixed(3);
  } else if (ui.damageFlash.style.opacity !== "0") {
    ui.damageFlash.style.opacity = "0";
  }

  if (state.directHitNoticeTimer > 0) state.directHitNoticeTimer = Math.max(0, state.directHitNoticeTimer - delta);
  if (state.playerPoisonTimer > 0) state.playerPoisonTimer = Math.max(0, state.playerPoisonTimer - delta);

  if (state.playerPoisonTimer > 0) {
    ui.combatStatus.textContent = "Poisoned";
    ui.combatStatus.style.color = "#a7ff88";
    ui.combatStatus.style.opacity = "0.58";
  } else if (state.directHitNoticeTimer > 0) {
    ui.combatStatus.textContent = "Hit";
    ui.combatStatus.style.color = "#ffc2c2";
    ui.combatStatus.style.opacity = `${Math.min(0.55, state.directHitNoticeTimer * 2.2)}`;
  } else if (ui.combatStatus.style.opacity !== "0") {
    ui.combatStatus.style.opacity = "0";
  }

  let nearbyHarvestNode = null;
  let nearestHarvestDistSq = Infinity;

  // Plume spawning is local-only. In multiplayer the server snapshot controls patch type/state.
  if (!mp.connected) {
    if (state.plumeCooldownTimer > 0) state.plumeCooldownTimer -= delta;
    state.plumeSpawnTimer += delta;
    if (state.plumeSpawnTimer >= CONFIG.spicePlumeSpawnCheckInterval) {
      state.plumeSpawnTimer -= CONFIG.spicePlumeSpawnCheckInterval;
      const hasActivePlume = spiceObjective.nodes.some(n => n.type === "plume" && n.active);
      if (!hasActivePlume && state.plumeCooldownTimer <= 0) {
        if (Math.random() < CONFIG.spicePlumeSpawnChance) {
          spiceObjective.spawnPlume();
        }
      }
    }
  }

  for (const node of spiceObjective.nodes) {
    if (!node.active) {
      if (!mp.connected) {
        node.respawnTimer = Math.max(0, node.respawnTimer - delta);
        if (node.respawnTimer === 0) {
          // Depleted plumes revert to small on respawn (slot returns to pool)
          if (node.type === "plume") node.type = "small";
          node.respawnCount += 1;
          spiceObjective.relocateNodeSeeded(node, node.respawnCount);
          setSpiceNodeActive(node, true);
        }
      }
      continue;
    }

    // Decay timer: ticks down after first successful harvest
    if (!mp.connected && node.decayTimer > 0) {
      node.decayTimer -= delta;
      if (node.decayTimer <= 0) {
        setSpiceNodeActive(node, false);
        if (node.type === "plume") {
          state.plumeCooldownTimer = CONFIG.spicePlumeCooldown;
        }
        continue;
      }
    }

    const pulseFactor = node.type === "plume" ? 1.6 : 1.0;
    const pulse = 0.5 + (0.5 * Math.sin(pulseTime * pulseFactor + node.phase));
    node.haze.material.opacity = 0.18 + (pulse * 0.12);
    node.inner.material.opacity = 0.12 + (pulse * 0.1);
    node.sparkles.material.opacity = 0.24 + (pulse * 0.28);
    node.sparkles.rotation.y += delta * 0.06;
    for (let i = 0; i < node.pockets.length; i += 1) {
      node.pockets[i].material.opacity = 0.1 + (pulse * (0.12 + (i * 0.015)));
    }
    node.crystalPivot.rotation.y += delta * (0.38 + (pulse * 0.26));
    node.crystalPivot.position.y = node.crystalBaseY + (Math.sin((pulseTime * 1.45) + node.phase) * 0.06);
    node.crystalCore.material.emissiveIntensity = 0.2 + (pulse * 0.42);
    node.crystalGlow.material.opacity = 0.08 + (pulse * 0.2);
    const glowScale = 1 + (pulse * 0.22);
    node.crystalGlow.scale.set(glowScale, 1 + (pulse * 0.36), glowScale);
    for (let i = 0; i < node.crystalShards.length; i += 1) {
      const shard = node.crystalShards[i];
      const bob = Math.sin((pulseTime * 2.1) + node.phase + (i * 0.9)) * 0.03;
      shard.position.y = shard.userData.baseY + bob;
      shard.rotation.y += delta * (0.55 + (i * 0.08));
    }

    if (state.spiceCarry >= CONFIG.spiceMaxCarry) continue;
    if (node.remaining <= 0) continue;

    const dx = player.position.x - node.x;
    const dz = player.position.z - node.z;
    const distSq = (dx * dx) + (dz * dz);
    if (
      distSq <= CONFIG.spiceHarvestRadius * CONFIG.spiceHarvestRadius &&
      distSq < nearestHarvestDistSq
    ) {
      nearbyHarvestNode = node;
      nearestHarvestDistSq = distSq;
    }
  }

  const canHarvest = Boolean(nearbyHarvestNode) && state.spiceCarry < CONFIG.spiceMaxCarry
    && (!mp.connected || !mp.race || mp.race.phase === "run");

  const harvestHeld = keyState.KeyE && !flight.piloting && !wormRide.canMount && !wormRide.active && !state.paused && controls.isLocked && state.wormPhase === "idle";
  if (state.harvestNode) {
    const activeNode = state.harvestNode.active ? state.harvestNode : null;
    if (!activeNode) {
      cancelHarvest();
    } else {
      const dx = player.position.x - activeNode.x;
      const dz = player.position.z - activeNode.z;
      const inRange = (dx * dx) + (dz * dz) <= CONFIG.spiceHarvestRadius * CONFIG.spiceHarvestRadius;
      const stable = player.userData.grounded && horizontalSpeed <= CONFIG.spiceHarvestMoveCancelSpeed;
      if (!harvestHeld || !inRange || !stable) {
        cancelHarvest();
      } else {
        state.harvestTimer += delta;
        const harvestPulse = 0.5 + (0.5 * Math.sin((state.elapsed * 2.4) + activeNode.phase));
        activeNode.haze.material.opacity = 0.34 + (harvestPulse * 0.16);
        activeNode.inner.material.opacity = 0.28 + (harvestPulse * 0.14);
        activeNode.sparkles.material.opacity = 0.5 + (harvestPulse * 0.24);
        for (const pocket of activeNode.pockets) {
          pocket.material.opacity = 0.24 + (harvestPulse * 0.16);
        }
        if (state.harvestTimer >= CONFIG.spiceHarvestDuration) {
          const bagSpace = CONFIG.spiceMaxCarry - state.spiceCarry;
          const take = Math.min(bagSpace, activeNode.remaining);
          if (!mp.connected) {
          state.spiceCarry += take;
          setSpiceCargoVisual(player, state.spiceCarry > 0);
          activeNode.remaining -= take;
          // Start decay timer on first successful harvest (>= 1 unit taken)
          if (!mp.connected && take > 0 && activeNode.decayTimer < 0) {
            activeNode.decayTimer = activeNode.type === "plume"
              ? CONFIG.spicePlumeDecayDuration
              : CONFIG.spiceSmallDecayDuration;
          }
          if (activeNode.remaining <= 0) {
            setSpiceNodeActive(activeNode, false);
            if (!mp.connected && activeNode.type === "plume") {
              state.plumeCooldownTimer = CONFIG.spicePlumeCooldown;
            }
          }
          }
          cancelHarvest(false);
          emitNoiseImpulse(0.2);
          mp.emit("harvestNode", {
            id: activeNode.id,
            type: activeNode.type,
            totalYield: activeNode.totalYield,
            takenAmount: take,
          });
        }
      }
    }
  } else if (
    harvestHeld &&
    canHarvest &&
    state.maulaReloadTimer === 0 &&
    player.userData.grounded &&
    horizontalSpeed <= CONFIG.spiceHarvestMoveCancelSpeed
  ) {
    state.harvestNode = nearbyHarvestNode;
    mp.emit("beginHarvest", { id: nearbyHarvestNode.id });
    state.harvestTimer = 0;
    emitNoiseImpulse(0.12);
  }

  state.canHarvest = canHarvest;
  state.interactHint = getSpicePrompt(canHarvest, nearDepot);
}

export function createSpiceObjective() {
  const nodes = [];
  const halfWorld = (GameWorld.CONFIG.raceSize * 0.5) - CONFIG.spiceNodeEdgePadding;
  const minSpacingSq = CONFIG.spiceNodeMinSpacing * CONFIG.spiceNodeMinSpacing;
  let reservedInitialPlumeSpawn = null;

  function rollNodeYield(type, nodeId, cycle = 0, tutorial = false) {
    if (tutorial || nodeId === CONFIG.spiceTutorialNodeId) {
      const localRng = mulberry32(((mapSeed ^ 0x2b7e6a11) + (cycle * 0x85ebca6b)) >>> 0);
      return Math.floor(randomRange(CONFIG.spiceTutorialYieldMin, CONFIG.spiceTutorialYieldMax + 1, localRng));
    }
    const yMin = type === "plume" ? CONFIG.spicePlumeYieldMin : CONFIG.spiceSmallYieldMin;
    const yMax = type === "plume" ? CONFIG.spicePlumeYieldMax : CONFIG.spiceSmallYieldMax;
    return Math.floor(randomRange(yMin, yMax + 1, rng));
  }

  function isValidSpiceNodeSpawn(x, z, excludeNode = null, spawnType = "small") {
    let blocked = false;
    for (const patch of rockPatches) {
      const dx = x - patch.x;
      const dz = z - patch.z;
      const clearance = patch.radius + CONFIG.spiceNodeMinSafeClearance;
      if ((dx * dx) + (dz * dz) < clearance * clearance) {
        blocked = true;
        break;
      }
    }
    if (blocked || getSurfaceType(x, z) !== "sand") return false;

    // At most one node near any given mesa; plumes never near a mesa
    for (const patch of rockPatches) {
      const proxRadius = patch.radius + CONFIG.spiceNodeMesaProximity;
      const proxSq = proxRadius * proxRadius;
      const dx = x - patch.x;
      const dz = z - patch.z;
      if ((dx * dx) + (dz * dz) < proxSq) {
        if (spawnType === "plume") return false;
        // Check if another active node is already near this mesa
        for (const node of nodes) {
          if (node === excludeNode || !node.active) continue;
          const ndx = node.x - patch.x;
          const ndz = node.z - patch.z;
          if ((ndx * ndx) + (ndz * ndz) < proxSq) return false;
        }
      }
    }

    if (reservedInitialPlumeSpawn && excludeNode?.id !== (CONFIG.spiceNodeCount - 1)) {
      const dx = x - reservedInitialPlumeSpawn.x;
      const dz = z - reservedInitialPlumeSpawn.z;
      if ((dx * dx) + (dz * dz) < minSpacingSq) return false;
    }

    for (const node of nodes) {
      if (node === excludeNode) continue;
      if (!node.active && node !== excludeNode) continue;

      const dx = x - node.x;
      const dz = z - node.z;
      if ((dx * dx) + (dz * dz) < minSpacingSq) {
        return false;
      }
    }

    return true;
  }

  function findSpiceNodeSpawn(excludeNode = null, spawnType = "small") {
    let attempts = 0;

    while (attempts < CONFIG.spiceNodeCount * 160) {
      attempts += 1;
      const x = randomRange(-halfWorld, halfWorld, rng);
      const z = randomRange(-halfWorld, halfWorld, rng);
      if (!isValidSpiceNodeSpawn(x, z, excludeNode, spawnType)) continue;

      return { x, z };
    }

    return null;
  }

  // Deterministic spawn position from a seed — all clients produce the same result
  function findSpiceNodeSpawnSeeded(seed, excludeNode = null, spawnType = "small") {
    const localRng = mulberry32(seed);
    let attempts = 0;
    while (attempts < CONFIG.spiceNodeCount * 160) {
      attempts += 1;
      const x = randomRange(-halfWorld, halfWorld, localRng);
      const z = randomRange(-halfWorld, halfWorld, localRng);
      if (!isValidSpiceNodeSpawn(x, z, excludeNode, spawnType)) continue;
      return { x, z };
    }
    return null;
  }

  function findSpiceNodeSpawnNearStart(excludeNode = null, spawnType = "plume") {
    const originX = CONFIG.playerStart.x;
    const originZ = CONFIG.playerStart.z;
    const distances = [88, 96, 108, 120, 132];
    const angles = [
      -0.18 * Math.PI,
      0.18 * Math.PI,
      -0.36 * Math.PI,
      0.36 * Math.PI,
      -0.54 * Math.PI,
      0.54 * Math.PI,
      -0.72 * Math.PI,
      0.72 * Math.PI,
      Math.PI,
      0,
    ];

    for (const distance of distances) {
      for (const angle of angles) {
        const x = originX + (Math.cos(angle) * distance);
        const z = originZ + (Math.sin(angle) * distance);
        if (!isValidSpiceNodeSpawn(x, z, excludeNode, spawnType)) continue;
        return { x, z };
      }
    }

    return null;
  }

  function findTutorialSpiceSpawn(excludeNode = null) {
    const originX = CONFIG.playerStart.x;
    const originZ = CONFIG.playerStart.z;
    const distances = [92, 104, 116];
    const angles = [
      -0.16 * Math.PI,
      0.16 * Math.PI,
      -0.3 * Math.PI,
      0.3 * Math.PI,
      -0.42 * Math.PI,
      0.42 * Math.PI,
      0,
    ];

    for (const distance of distances) {
      for (const angle of angles) {
        const x = originX + (Math.cos(angle) * distance);
        const z = originZ + (Math.sin(angle) * distance);
        if (!isValidSpiceNodeSpawn(x, z, excludeNode, "small")) continue;
        return { x, z };
      }
    }

    return findSpiceNodeSpawnNearStart(excludeNode, "small") || findSpiceNodeSpawn(excludeNode, "small");
  }

  function placeSpiceNode(node, x, z) {
    node.x = x;
    node.z = z;
    node.phase = randomRange(0, Math.PI * 2, rng);
    node.seed = randomRange(0, Math.PI * 2, rng);
    node.totalYield = rollNodeYield(node.type, node.id, node.respawnCount, node.tutorial);
    node.remaining = node.totalYield;
    node.group.position.set(x, sampleGroundHeight(x, z), z);
    updateSpicePatchVisual(node);
  }

  function replaceMeshGeometry(mesh, geometry) {
    if (mesh.geometry) mesh.geometry.dispose();
    mesh.geometry = geometry;
  }

  function buildSparkleGeometry(worldX, worldZ, radius, baseY, seed) {
    const sparkleRng = mulberry32((Math.floor(seed * 1000000) ^ mapSeed) >>> 0);
    const positions = new Float32Array(CONFIG.spicePatchSparkleCount * 3);

    for (let i = 0; i < CONFIG.spicePatchSparkleCount; i += 1) {
      const angle = sparkleRng() * Math.PI * 2;
      const dist = radius * Math.sqrt(0.12 + (sparkleRng() * 0.88));
      const localX = Math.cos(angle) * dist;
      const localZ = Math.sin(angle) * dist;
      const localY = (sampleGroundHeight(worldX + localX, worldZ + localZ) - baseY)
        + 0.18
        + (sparkleRng() * 0.18);
      const index = i * 3;
      positions[index] = localX;
      positions[index + 1] = localY;
      positions[index + 2] = localZ;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    return geometry;
  }

  function updateSpicePatchVisual(node) {
    const baseY = sampleGroundHeight(node.x, node.z);
    const isPlume = node.type === "plume";
    const patchRadius = isPlume ? CONFIG.spicePatchRadius * 1.5 : CONFIG.spicePatchRadius;
    const pocketRng = mulberry32((Math.floor(node.seed * 1000000) ^ 0x5f35791d) >>> 0);
    const crystalRng = mulberry32((Math.floor(node.seed * 1000000) ^ 0x93a74c11) >>> 0);
    node.group.position.set(node.x, baseY, node.z);

    replaceMeshGeometry(
      node.haze,
      createSpicePatchGeometry(node.x, node.z, patchRadius, 52, node.seed + 0.2, baseY, 0.08, 0.22)
    );
    replaceMeshGeometry(
      node.inner,
      createSpicePatchGeometry(
        node.x,
        node.z,
        CONFIG.spiceHarvestRadius * 0.82,
        40,
        node.seed + 1.1,
        baseY,
        0.12,
        0.18
      )
    );

    for (let i = 0; i < node.pockets.length; i += 1) {
      const angle = pocketRng() * Math.PI * 2;
      const dist = randomRange(CONFIG.spiceHarvestRadius * 0.12, CONFIG.spiceHarvestRadius * 0.42, pocketRng);
      const offsetX = Math.cos(angle) * dist;
      const offsetZ = Math.sin(angle) * dist;
      const radius = randomRange(CONFIG.spicePatchPocketRadius * 0.7, CONFIG.spicePatchPocketRadius * 1.2, pocketRng);
      const pocket = node.pockets[i];
      pocket.position.set(offsetX, 0, offsetZ);
      replaceMeshGeometry(
        pocket,
        createSpicePatchGeometry(
          node.x + offsetX,
          node.z + offsetZ,
          radius,
          24,
          node.seed + (i * 1.7) + 2.4,
          baseY,
          0.16,
          0.16
        )
      );
    }

    if (node.sparkles.geometry) node.sparkles.geometry.dispose();
    node.sparkles.geometry = buildSparkleGeometry(
      node.x,
      node.z,
      CONFIG.spiceHarvestRadius * 0.92,
      baseY,
      node.seed + 3.6
    );

    node.crystalBaseY = 0.48 + ((crystalRng() - 0.5) * 0.14);
    node.crystalPivot.position.y = node.crystalBaseY;
    node.crystalPivot.rotation.y = crystalRng() * Math.PI * 2;

    for (let i = 0; i < node.crystalShards.length; i += 1) {
      const shard = node.crystalShards[i];
      const angle = (i / node.crystalShards.length) * Math.PI * 2 + (crystalRng() * 0.5);
      const radius = randomRange(0.56, 1.02, crystalRng);
      shard.position.set(
        Math.cos(angle) * radius,
        randomRange(0.06, 0.36, crystalRng),
        Math.sin(angle) * radius
      );
      shard.userData.baseY = shard.position.y;
      shard.scale.setScalar(randomRange(0.78, 1.24, crystalRng));
      shard.rotation.set(
        randomRange(-0.5, 0.5, crystalRng),
        randomRange(0, Math.PI * 2, crystalRng),
        randomRange(-0.5, 0.5, crystalRng)
      );
    }

    if (isPlume) {
      node.crystalPivot.scale.setScalar(1.8);
      node.crystalCore.material.emissiveIntensity = 0.45;
    } else {
      node.crystalPivot.scale.setScalar(1.0);
      node.crystalCore.material.emissiveIntensity = 0.2;
    }
  }

  const crystalCoreGeometry = new THREE.OctahedronGeometry(0.5, 0);
  const crystalShardGeometry = new THREE.OctahedronGeometry(0.24, 0);

  // Shared mesh hierarchy builder for both small and plume nodes
  function buildNodeMeshes() {
    const group = new THREE.Group();
    const haze = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ color: 0xd98e33, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide })
    );
    haze.renderOrder = 3;
    group.add(haze);

    const inner = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ color: 0xffd56f, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide })
    );
    inner.renderOrder = 4;
    group.add(inner);

    const pockets = [];
    for (let i = 0; i < 3; i += 1) {
      const pocket = new THREE.Mesh(
        new THREE.BufferGeometry(),
        new THREE.MeshBasicMaterial({ color: 0xffefb0, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide })
      );
      pocket.renderOrder = 5;
      group.add(pocket);
      pockets.push(pocket);
    }

    const sparkles = new THREE.Points(
      new THREE.BufferGeometry(),
      new THREE.PointsMaterial({ color: 0xfff2c4, size: 0.72, transparent: true, opacity: 0.44, depthWrite: false, sizeAttenuation: true })
    );
    sparkles.renderOrder = 6;
    group.add(sparkles);

    const crystalPivot = new THREE.Group();
    crystalPivot.position.y = 0.46;
    group.add(crystalPivot);

    const crystalCore = new THREE.Mesh(crystalCoreGeometry, new THREE.MeshStandardMaterial({
      color: 0xf6c766, emissive: 0xc27a20, emissiveIntensity: 0.2, roughness: 0.24, metalness: 0.08, flatShading: true,
    }));
    crystalCore.castShadow = CONFIG.shadowEnabled;
    crystalCore.receiveShadow = CONFIG.shadowEnabled;
    crystalCore.scale.set(1, 1.44, 1);
    crystalPivot.add(crystalCore);

    const crystalShards = [];
    for (let i = 0; i < 4; i += 1) {
      const shard = new THREE.Mesh(crystalShardGeometry, new THREE.MeshStandardMaterial({
        color: 0xffd786, emissive: 0xa96d1a, emissiveIntensity: 0.14, roughness: 0.3, metalness: 0.06, flatShading: true,
      }));
      shard.castShadow = CONFIG.shadowEnabled;
      shard.receiveShadow = CONFIG.shadowEnabled;
      crystalPivot.add(shard);
      crystalShards.push(shard);
    }

    const crystalGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.8, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xffcc73, transparent: true, opacity: 0.12, depthWrite: false })
    );
    crystalGlow.position.y = 0.14;
    crystalPivot.add(crystalGlow);

    scene.add(group);
    return { group, haze, inner, pockets, sparkles, crystalPivot, crystalCore, crystalShards, crystalGlow };
  }

  function makeNode(type, id, active) {
    const meshes = buildNodeMeshes();
    const tutorial = id === 0 || id === 1;
    const totalYield = rollNodeYield(type, id, 0, tutorial);
    const tutorialLabel = tutorial
      ? createHintLabel(
        ["HOLD E TO HARVEST", "HARVESTING CREATES NOISE", "DON'T STAY TOO LONG"],
        "#ffe4a4",
        7.6,
        2.45
      )
      : null;
    if (tutorialLabel) {
      tutorialLabel.position.set(0, 6.3, 0);
      meshes.group.add(tutorialLabel);
    }
    return {
      x: 0, z: 0,
      ...meshes,
      crystalBaseY: 0.46,
      phase: randomRange(0, Math.PI * 2, rng),
      seed: randomRange(0, Math.PI * 2, rng),
      active: false,
      respawnTimer: 0,
      respawnCount: 0,
      tutorial,
      tutorialLabel,
      type,
      totalYield,
      remaining: totalYield,
      decayTimer: -1,
      id,
    };
  }

  let pendingInitialPlumeNode = null;
  for (const initial of GameWorld.initialNodes(mapSeed, terrain)) {
    const node = makeNode(initial.type, initial.id);
    placeSpiceNode(node, initial.x, initial.z);
    node.active = true;
    node.group.visible = true;
    nodes.push(node);
    if (initial.type === "plume") pendingInitialPlumeNode = node;
  }

  spiceObjective = {
    nodes,
    refreshNodeVisual(node) {
      updateSpicePatchVisual(node);
    },
    relocateNode(node) {
      if (node.tutorial) {
        placeSpiceNode(node, node.x, node.z);
        return true;
      }
      const spawn = findSpiceNodeSpawn(node, node.type);
      if (!spawn) return false;
      placeSpiceNode(node, spawn.x, spawn.z);
      return true;
    },
    // Deterministic relocation — all clients pick the same position for a given respawnCount
    relocateNodeSeeded(node, respawnCount) {
      if (node.tutorial) {
        placeSpiceNode(node, node.x, node.z);
        return true;
      }
      if (node.id >= GameWorld.CONFIG.frontierStart && node.type === "small") {
        const spawn = GameWorld.spicePosition(mapSeed, node.id, respawnCount, node.type, nodes, terrain);
        placeSpiceNode(node, spawn.x, spawn.z);
        return true;
      }
      const seed = ((mapSeed ^ (node.id * 0x9e3779b9) ^ (respawnCount * 0x517cc1b7)) >>> 0);
      const spawn = findSpiceNodeSpawnSeeded(seed, node, node.type);
      if (!spawn) return false;
      placeSpiceNode(node, spawn.x, spawn.z);
      return true;
    },
    // Fire the deferred initial plume event (call once after pointer lock)
    fireInitialPlumeEvent() {
      if (pendingInitialPlumeNode) {
        triggerSpicePlumeEvent(pendingInitialPlumeNode);
        pendingInitialPlumeNode = null;
      }
    },
    // Find an inactive node, convert it to plume, place + activate
    spawnPlume() {
      // Check: is there already an active plume?
      if (nodes.some(n => n.type === "plume" && n.active)) return false;
      // Find an inactive node to convert
      const slot = nodes.find(n => !n.active);
      if (!slot) return false;
      slot.type = "plume";
      const spawn = findSpiceNodeSpawn(slot, "plume");
      if (!spawn) { slot.type = "small"; return false; }
      placeSpiceNode(slot, spawn.x, spawn.z);
      slot.active = true;
      slot.group.visible = true;
      triggerSpicePlumeEvent(slot);
      return true;
    },
  };
  return spiceObjective;
}

// ── Plume Spawn Event ─────────────────────────────────────────────────────

function triggerSpicePlumeEvent(node) {
  cleanupPlumeEvent();
  const baseY = sampleGroundHeight(node.x, node.z);

  // A) Ground burst ring — large expanding shockwave visible from far away
  const ringGeo = new THREE.RingGeometry(0.5, 1.8, 32);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xc89760, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.set(node.x, baseY + 0.15, node.z);
  ring.renderOrder = 10;
  scene.add(ring);
  plumeEventState.burstRing = { mesh: ring, mat: ringMat };

  // B) Dust cloud puffs — tall eruption column with wide spread
  const dustGeo = new THREE.SphereGeometry(2, 6, 5);
  const puffs = [];
  for (let i = 0; i < 16; i += 1) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xb8864a, transparent: true, opacity: 0.55, depthWrite: false,
    });
    const puff = new THREE.Mesh(dustGeo, mat);
    const angle = (i / 16) * Math.PI * 2 + Math.random() * 0.4;
    const outSpeed = 4 + Math.random() * 8;
    const upSpeed = 5 + Math.random() * 8;
    puff.position.set(node.x, baseY + 0.5 + Math.random() * 1.0, node.z);
    puff.scale.setScalar(0.8 + Math.random() * 0.6);
    puff.renderOrder = 11;
    scene.add(puff);
    puffs.push({ mesh: puff, mat, vx: Math.cos(angle) * outSpeed, vz: Math.sin(angle) * outSpeed, vy: upSpeed, scaleRate: 2.5 + Math.random() * 1.5 });
  }
  plumeEventState.dustPuffs = puffs;

  // C) Core flash — intense flare
  plumeEventState.coreNode = node;
  node.crystalCore.material.emissiveIntensity = 6.0;
  if (node.crystalGlow) {
    node.crystalGlow.material.opacity = 1.0;
    node.crystalGlow.scale.setScalar(5.0);
  }

  sfx.spiceBlow.play({ volumeMultiplier: 1.4 });
  if (!mp.connected) emitNoiseHotspot("spice_blow", node.group.position, 0.82, {
    radius: 230,
    ttl: 12,
    signLevel: 0.76,
  });
  plumeEventState.active = true;
  plumeEventState.elapsed = 0;
}

export function updatePlumeEvent(delta) {
  if (!plumeEventState || !plumeEventState.active) return;
  plumeEventState.elapsed += delta;
  const t = plumeEventState.elapsed;

  // A) Burst ring: expand and fade over 1.5s
  if (plumeEventState.burstRing) {
    const bt = Math.min(t / 1.5, 1);
    const ring = plumeEventState.burstRing;
    const scale = 1 + bt * 55;
    ring.mesh.scale.set(scale, scale, scale);
    ring.mat.opacity = 0.9 * (1 - bt);
    if (bt >= 1) {
      scene.remove(ring.mesh);
      ring.mesh.geometry.dispose();
      ring.mat.dispose();
      plumeEventState.burstRing = null;
    }
  }

  // B) Dust puffs: rise, expand, fade over 6s
  for (let i = plumeEventState.dustPuffs.length - 1; i >= 0; i -= 1) {
    const p = plumeEventState.dustPuffs[i];
    const dt = Math.min(t / 6.0, 1);
    const drag = 1 - dt * 0.7;
    p.mesh.position.x += p.vx * delta * drag;
    p.mesh.position.y += p.vy * delta * drag;
    p.mesh.position.z += p.vz * delta * drag;
    p.vy -= delta * 1.2;
    p.mesh.scale.setScalar(p.mesh.scale.x + p.scaleRate * delta);
    p.mat.opacity = 0.55 * (1 - dt);
    if (dt >= 1) {
      scene.remove(p.mesh);
      p.mat.dispose();
      plumeEventState.dustPuffs.splice(i, 1);
    }
  }

  // C) Core flash lerp back over 2.0s
  if (plumeEventState.coreNode && t < 2.0) {
    const node = plumeEventState.coreNode;
    const ft = Math.min(t / 2.0, 1);
    node.crystalCore.material.emissiveIntensity = 6.0 + (0.45 - 6.0) * ft;
    if (node.crystalGlow) {
      node.crystalGlow.material.opacity = 1.0 + (0.2 - 1.0) * ft;
      node.crystalGlow.scale.setScalar(5.0 + (1.3 - 5.0) * ft);
    }
  }

  if (!plumeEventState.burstRing && plumeEventState.dustPuffs.length === 0 && t >= 2.0) {
    plumeEventState.active = false;
    plumeEventState.coreNode = null;
  }
}

function cleanupPlumeEvent() {
  if (plumeEventState.burstRing) {
    scene.remove(plumeEventState.burstRing.mesh);
    plumeEventState.burstRing.mesh.geometry.dispose();
    plumeEventState.burstRing.mat.dispose();
    plumeEventState.burstRing = null;
  }
  for (const p of plumeEventState.dustPuffs) {
    scene.remove(p.mesh);
    p.mat.dispose();
  }
  plumeEventState.dustPuffs = [];
  plumeEventState.active = false;
  plumeEventState.coreNode = null;
}

export function createSpiceDepot(startPatch = rockPatches[0], title) {
  const depotX = startPatch.x;
  const depotZ = startPatch.z - 10;
  const depotY = sampleGroundHeight(depotX, depotZ);

  const group = new THREE.Group();
  group.position.set(depotX, depotY, depotZ);
  scene.add(group);

  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x6e5c3e, roughness: 0.94, metalness: 0.0, flatShading: true });

  // Hexagonal pedestal base
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.7, 1.1, 6), stoneMat);
  base.position.y = 0.55;
  group.add(base);

  // Narrow neck connecting base to funnel
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 1.3, 0.55, 6), stoneMat);
  neck.position.y = 1.375;
  group.add(neck);

  // Funnel/hopper body — wide mouth at top, narrow at bottom = clearly a receptacle
  const funnelMat = new THREE.MeshStandardMaterial({ color: 0x5a4a2e, roughness: 0.88, metalness: 0.05, flatShading: true });
  const funnel = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 0.62, 2.1, 8), funnelMat);
  funnel.position.y = 2.7;
  group.add(funnel);

  // Outer rim lip at top of funnel
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x7a6040, roughness: 0.8, metalness: 0.12, flatShading: true });
  const funnelRim = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.22, 6, 16), rimMat);
  funnelRim.rotation.x = Math.PI / 2;
  funnelRim.position.y = 3.75;
  group.add(funnelRim);

  // Inner glow — emissive amber disk at the mouth, like pooled spice inside
  const crystalMat = new THREE.MeshStandardMaterial({
    color: 0xd4720e, emissive: 0xff7700, emissiveIntensity: 0.6,
    roughness: 0.3, metalness: 0.2, flatShading: true, side: THREE.DoubleSide,
  });
  const mouthGlow = new THREE.Mesh(new THREE.CircleGeometry(2.3, 8), crystalMat);
  mouthGlow.rotation.x = -Math.PI / 2;
  mouthGlow.position.y = 3.72;
  group.add(mouthGlow);

  // Halo beacon — pulses when player carries spice to guide them back
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xff8800, transparent: true, opacity: 0.0, depthWrite: false, side: THREE.BackSide,
  });
  const halo = new THREE.Mesh(new THREE.SphereGeometry(5.0, 8, 6), haloMat);
  halo.position.y = 2.5;
  group.add(halo);

  const bankLabel = createBankLabel("#ffd07a", title);
  bankLabel.position.set(0, 7.4, 0);
  group.add(bankLabel);

  const beaconMat = new THREE.MeshBasicMaterial({
    color: 0xffb347,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 4.0, 18, 12, 1, true), beaconMat);
  beacon.position.y = 9.0;
  group.add(beacon);

  const zoneMat = new THREE.MeshBasicMaterial({
    color: 0xffc470,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const zoneRing = new THREE.Mesh(new THREE.RingGeometry(6.9, 7.6, 36), zoneMat);
  zoneRing.rotation.x = -Math.PI / 2;
  zoneRing.position.y = 0.08;
  group.add(zoneRing);

  let depositFlash = 0;

  return {
    worldPos: new THREE.Vector3(depotX, depotY, depotZ),
    depositRadius: CONFIG.spiceDepositRadius,
    triggerDeposit() { depositFlash = 1.0; },
    update(delta, elapsed, carrying, nearDepot = false) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 2.2);
      crystalMat.emissiveIntensity = depositFlash > 0
        ? 2.0 + depositFlash * 3.5
        : (carrying ? 0.65 + pulse * 1.0 : 0.4 + pulse * 0.25);
      depositFlash = Math.max(0, depositFlash - delta * 3.0);
      haloMat.opacity = carrying ? 0.07 + pulse * 0.16 : 0.02 + pulse * 0.03;
      const beaconPulse = 0.5 + 0.5 * Math.sin(elapsed * 1.6);
      const focusBoost = nearDepot ? 0.1 : 0;
      beaconMat.opacity = carrying
        ? 0.16 + beaconPulse * 0.24 + focusBoost
        : 0.06 + beaconPulse * 0.08;
      zoneMat.opacity = nearDepot
        ? 0.28 + pulse * 0.12
        : (carrying ? 0.12 + pulse * 0.08 : 0.08);
      const viewDistance = camera.position.distanceTo(this.worldPos);
      const labelScale = Math.min(1, viewDistance * camera.aspect * 0.068);
      bankLabel.scale.set(8.8 * labelScale, 2.8 * labelScale, 1);
      bankLabel.material.opacity = (carrying ? 0.96 : 0.78) * THREE.MathUtils.smoothstep(viewDistance, 6, 13);
      zoneRing.rotation.z += delta * 0.12;
    },
  };
}

const droppedSpiceGeo = new THREE.BoxGeometry(0.5, 0.15, 0.5);

export function spawnDroppedSpice(px, pz, amount = 1, serverDropId = null) {
  const groundY = samplePlayerGroundHeight(px, pz);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xc4780a,
    emissive: 0xff8800,
    emissiveIntensity: 1.0,
    roughness: 0.3,
    metalness: 0.2,
    flatShading: true,
    transparent: true,
    opacity: 1.0,
  });
  const mesh = new THREE.Mesh(droppedSpiceGeo, mat);
  mesh.position.set(px, groundY + 0.08, pz);
  scene.add(mesh);
  droppedSpicePickups.push({ mesh, mat, timer: 15, baseY: groundY + 0.08, amount, dropId: serverDropId });
}

// Frees the GPU buffers of a removed object tree (shared resources simply re-upload if reused).
export function disposeObject3D(root) {
  root.traverse((obj) => {
    obj.geometry?.dispose();
    const materials = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : []);
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if (value?.isTexture) value.dispose();
      }
      material.dispose();
    }
  });
}

export function removeDropById(dropId) {
  for (let i = droppedSpicePickups.length - 1; i >= 0; i--) {
    if (droppedSpicePickups[i].dropId === dropId) {
      scene.remove(droppedSpicePickups[i].mesh);
      droppedSpicePickups[i].mat.dispose();
      droppedSpicePickups.splice(i, 1);
      return;
    }
  }
}

export function setDropAmountById(dropId, amount) {
  for (const drop of droppedSpicePickups) {
    if (drop.dropId !== dropId) continue;
    drop.amount = Math.max(0, Math.floor(Number(amount) || 0));
    drop.pickupPending = false;
    return true;
  }
  return false;
}

export function triggerSpicePickupNumber(amount) {
  const el = document.createElement("div");
  el.className = "damage-number spice-pickup";
  el.textContent = "+" + amount + " Spice";
  el.style.left = (window.innerWidth * 0.5) + "px";
  el.style.top = (window.innerHeight * 0.45) + "px";
  ui.damageNumbers.appendChild(el);
  setTimeout(() => el.remove(), 1000);
}

const DROPPED_SPICE_DECAY = 15;
const DROPPED_SPICE_PICKUP_RADIUS_SQ = 3 * 3;
const DROPPED_SPICE_SINK_THRESHOLD = 0.4; // start sinking when 40% life remains

export function updateDroppedSpice(delta) {
  for (let i = droppedSpicePickups.length - 1; i >= 0; i--) {
    const drop = droppedSpicePickups[i];
    drop.timer -= delta;

    const t = drop.timer / DROPPED_SPICE_DECAY; // 1→0 over lifetime

    if (t > DROPPED_SPICE_SINK_THRESHOLD) {
      // Bob gently on surface
      drop.mesh.position.y = drop.baseY + Math.sin(state.elapsed * 2.5) * 0.06;
      drop.mat.opacity = 1.0;
    } else {
      // Sink into sand and fade
      const sinkT = t / DROPPED_SPICE_SINK_THRESHOLD; // 1→0 during final 40%
      drop.mesh.position.y = drop.baseY - (1 - sinkT) * 0.5;
      drop.mat.opacity = sinkT * sinkT;
    }

    drop.mat.emissiveIntensity = 0.7 + Math.sin(state.elapsed * 3.5) * 0.4;

    // Pickup — if player has bag space
    if (!flight.piloting && state.spiceCarry < CONFIG.spiceMaxCarry && drop.timer > 0 && (!mp.connected || !mp.race || mp.race.phase === "run")) {
      const dx = player.position.x - drop.mesh.position.x;
      const dz = player.position.z - drop.mesh.position.z;
      if (dx * dx + dz * dz <= DROPPED_SPICE_PICKUP_RADIUS_SQ) {
        if (mp.connected) {
          if (drop.dropId != null) {
            // Ask server to validate pickup (only once)
            if (!drop.pickupPending || performance.now() - drop.pickupPendingAt > 1000) {
              drop.pickupPending = true;
              drop.pickupPendingAt = performance.now();
              mp.emit("pickupSpiceDrop", drop.dropId);
            }
          }
        } else {
          // Single-player: immediate pickup
          const take = Math.min(drop.amount, CONFIG.spiceMaxCarry - state.spiceCarry);
          state.spiceCarry += take;
          setSpiceCargoVisual(player, state.spiceCarry > 0);
          triggerSpicePickupNumber(take);
          broadcastWormRadio("Spice recovered from fallen warrior.");
          drop.amount -= take;
          if (drop.amount) continue;
          scene.remove(drop.mesh);
          drop.mat.dispose();
          droppedSpicePickups.splice(i, 1);
        }
        continue;
      }
    }

    if (drop.timer <= 0) {
      scene.remove(drop.mesh);
      drop.mat.dispose();
      droppedSpicePickups.splice(i, 1);
    }
  }
}
