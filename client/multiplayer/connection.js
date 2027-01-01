// Socket.IO connection: sending moves and applying what the server says.
import * as THREE from "three";
import { CONFIG, PAGE_PARAMS } from "../config.js";
import { pushKillFeedMessage, updatePlayerCount } from "../hud.js";
import {
  MAP_SEED, camera, climbing, flight, harvester, homeDepot, patrol, player, scene, queryParams, raptorWeapons, sfx, spiceObjective, stormSystem, thumper,
} from "../main.js";
import { triggerKnifeImpact } from "../weapons/knife.js";
import { tempKnifeDir } from "../scratch.js";
import { endDeath, startDeath } from "../player/death.js";
import { spillBlood } from "../effects/blood.js";
import { bodyCenter } from "../player/player-model.js";
import { refillMaulaToFull } from "../weapons/maula.js";
import { isHolstered } from "../player/movement.js";
import {
  addRemotePlayer, removeRemotePlayer, spawnRemoteDart, updateRemoteCombatFx, updateRemotePlayers,
} from "./remote-players.js";
import { rememberServerSeed, stripSeedFromUrl } from "../world/seed.js";
import { isShieldOperational, showReaction } from "../shield.js";
import { respawnAtBase } from "../player/spawn.js";
import {
  applyNetworkSpiceNodeState, cancelHarvest, droppedSpicePickups, removeDropById, setDropAmountById,
  setSpiceCargoVisual, setSpiceNodeActive, spawnDroppedSpice, triggerSpicePickupNumber, showCargoDelivery,
} from "../missions/spice.js";
import { glider, mp, pendingRemoteCarry, remotePlayers, state, ui, wormRide } from "../state.js";
import { triggerDamageNumberAtPosition, triggerRemoteShieldBlockFeedback } from "../targets.js";
import { sampleGroundHeight } from "../world/arrakis/terrain.js";
import { setThumperActive } from "../worms/thumper.js";
import { applyNetworkWormJolt, applyNetworkWormRide, applyNetworkWorms, resetWormList } from "../worms/worm-fleet.js";
import { noteWormFed, stopLocalRide } from "../worms/worm-ride.js";
import {
  applyNetworkWormState, applyNetworkWormStrike, broadcastWormRadio, isLocalWormDeathPhase,
  startNetworkWormDevour, startWormCrush,
} from "../worms/worm.js";

export function getSynchronizedWorldTimeSeconds() {
  if (mp.connected && state.serverWorldTimeBase !== null) {
    const nowSec = performance.now() * 0.001;
    return state.serverWorldTimeBase + Math.max(0, nowSec - state.serverWorldTimeStamp);
  }
  return state.elapsed;
}

function applySpawnProtectionFromServer(protectedUntil) {
  const expiresAt = Number(protectedUntil);
  if (!Number.isFinite(expiresAt)) return;
  const remaining = expiresAt - getSynchronizedWorldTimeSeconds();
  state.spawnProtectionTimer = Math.max(state.spawnProtectionTimer, remaining);
}

// ── Multiplayer ────────────────────────────────────────────────────────────
export function sanitizePlayerName(raw) {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/\s+/g, " ")
    .replace(/[^\w .'-]/g, "")
    .trim()
    .slice(0, 24);
}

export function getPreferredPlayerName() {
  const candidates = ["utm_name", "name", "player_name", "player"];
  for (const key of candidates) {
    const value = sanitizePlayerName(queryParams.get(key) || "");
    if (value) {
      try { localStorage.setItem("spice_player_name", value); } catch {}
      return value;
    }
  }
  try {
    return sanitizePlayerName(localStorage.getItem("spice_player_name") || "");
  } catch {
    return "";
  }
}

function getOrCreatePlayerToken() {
  const storageKey = "spice_player_token";
  const makeToken = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  };
  try {
    const existing = String(localStorage.getItem(storageKey) || "").trim();
    if (/^[a-z0-9_-]{12,64}$/i.test(existing)) return existing;
    const token = makeToken();
    localStorage.setItem(storageKey, token);
    return token;
  } catch {
    return makeToken();
  }
}

function hashString32(value) {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function getPlayerAccentColor(team, playerId = "") {
  const fremenPalette = [0xffc05e, 0xf3d384, 0xffa26a, 0xd0d88a];
  const harkPalette = [0xff5c5c, 0xff7f6c, 0xd99880, 0xe58d6a];
  const palette = team === "fremen" ? fremenPalette : harkPalette;
  const idx = playerId ? (hashString32(playerId) % palette.length) : 0;
  return palette[idx];
}

function applyNetworkCarryUpdate({ id, spiceCarry }) {
  const carry = THREE.MathUtils.clamp(Math.floor(Number(spiceCarry) || 0), 0, CONFIG.spiceMaxCarry);
  if (mp.socket && id === mp.socket.id) {
    state.spiceCarry = carry;
    setSpiceCargoVisual(player, carry > 0);
    return;
  }
  const rp = remotePlayers.get(id);
  if (rp) {
    rp.data.spiceCarry = carry;
    setSpiceCargoVisual(rp.mesh, carry > 0);
  } else {
    pendingRemoteCarry.set(id, carry);
  }
}

function applyDepositAccepted({ amount, spiceCarry, scores, health, bonus }) {
  const depositedAmount = Math.max(0, Math.floor(Number(amount) || 0));
  if (Number.isFinite(Number(spiceCarry))) {
    state.spiceCarry = THREE.MathUtils.clamp(Math.floor(Number(spiceCarry) || 0), 0, CONFIG.spiceMaxCarry);
    setSpiceCargoVisual(player, state.spiceCarry > 0);
  }
  if (mp.team && typeof scores?.[mp.team] === "number") {
    mp.scores = { ...scores };
    state.spiceScore = scores[mp.team];
  }
  if (typeof health === "number") {
    state.playerHealth = health;
  }
  state.playerPoisonTimer = 0;
  state.rifleAmmo = CONFIG.rifleCapacity;
  state.rockets = state.launcher.capacity;
  const maulaRefillCount = refillMaulaToFull();
  state.depositToastTimer = 2.8;
  state.depositToastMessage = maulaRefillCount > 0
    ? `Spice deposited  ✦  Bank: ${state.spiceScore}  ✦  Darts refilled`
    : `Spice deposited  ✦  Bank: ${state.spiceScore}`;
  if (depositedAmount > 0) {
    if (bonus) state.depositToastMessage = `Banked ${depositedAmount} spice  ✦  First plume +${bonus}`;
    ui.depositToast.classList.remove("show");
    homeDepot().triggerDeposit();
  }
}

// Send position to server at ~20hz
const aimDir = new THREE.Vector3();
const knifeImpact = new THREE.Vector3();
export function sendMoveUpdate() {
  if (flight.passenger) return;
  camera.getWorldDirection(aimDir);
  mp.emit("move", {
    x: player.position.x,
    y: player.position.y,
    z: player.position.z,
    rotY: player.rotation.y,
    equipped: state.equippedWeapon,
    shieldActive: isShieldOperational(),
    noiseLevel: state.noiseLevel,
    signLevel: state.signLevel,
    harvestActive: Boolean(state.harvestNode),
    climbing: climbing.state.mode === "hands",
    crouching: Boolean(player.userData.crouching),
    gliding: glider.active || undefined,
    holstered: isHolstered(),
    aimPitch: Math.asin(THREE.MathUtils.clamp(aimDir.y, -1, 1)),
    aimYaw: Math.atan2(aimDir.x, aimDir.z),
    swing: state.knifeSwings,
    vehicleMode: flight.piloting ? flight.mode : undefined,
    raptorSupport: !wormRide.active && player.userData.grounded ? player.userData.raptorSupport : undefined,
    beamEnd: state.lasgunBeamTimer > 0
      ? { x: state.lasgunBeamEnd.x, y: state.lasgunBeamEnd.y, z: state.lasgunBeamEnd.z }
      : null,
    thumperActive: thumper.active,
  });
}

export function tickMultiplayer(delta) {
  updateRemotePlayers(delta);
  updateRemoteCombatFx(delta);
  if (!mp.connected) return;
  mp.sendTimer += delta;
  if (mp.sendTimer >= 0.05) {
    mp.sendTimer = 0;
    sendMoveUpdate();
  }
}

export function initMultiplayer() {
  try {
    if (mp.connecting || mp.connected || mp.socket) return;
    mp.connecting = true;
    // The game server serves this page, so multiplayer connects back to wherever it came from.
    const serverUrl = window.location.origin && window.location.origin !== "null"
      ? window.location.origin
      : "http://localhost:3001";

    if (!serverUrl || PAGE_PARAMS.has("solo")) {
      mp.connecting = false;
      console.log("[MP] No server URL or ?solo — running offline");
      return;
    }

    const probeOptions = { method: "GET" };
    if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
      probeOptions.signal = AbortSignal.timeout(2000);
    }

    // Probe the server first — only connect if it's actually up.
    // Keep this fully isolated from local rendering startup.
    fetch(serverUrl, probeOptions)
      .then(response => { if (!response.ok) throw new Error("Server unavailable"); connectMultiplayer(serverUrl); })
      .catch(() => {
        mp.connecting = false;
        console.log("[MP] Server not reachable — running offline");
      });
  } catch (error) {
    mp.connecting = false;
    console.warn("[MP] Multiplayer init failed — running offline", error);
  }
}

function connectMultiplayer(serverUrl) {
  if (mp.socket) return;
  const playerName = getPreferredPlayerName();
  const playerToken = getOrCreatePlayerToken();
  mp.playerName = playerName;
  const socket = io(serverUrl, {
    transports: ["websocket", "polling"],
    reconnectionDelay: 2000,
    reconnectionDelayMax: 10000,
    closeOnBeforeunload: true,
    auth: {
      seed: MAP_SEED,
      playerToken,
      ...(playerName ? { name: playerName } : {}),
    },
  });
  mp.socket = socket;

  socket.on("connect", () => {
    mp.socket = socket;
    mp.connecting = false;
    mp.connected = true;
    mp.serverFull = false;
    mp.lastWormStrikeIds = {};
    console.log("[MP] Connected:", socket.id);
    updatePlayerCount();
  });

  socket.on("disconnect", (reason, details) => {
    patrol.reset();
    if (flight.passenger) flight.forceExit();
    raptorWeapons.ordnance.reset();
    wormRide.riderId = null;
    stopLocalRide("lost");
    resetWormList();
    if (reason === "io server disconnect" && !mp.sessionReplaced) {
      setTimeout(() => { if (!socket.connected) socket.connect(); }, mp.serverFull ? 15000 : 3000);
    }
    mp.connecting = false;
    mp.connected = false;
    mp.team = null;
    for (const id of [...remotePlayers.keys()]) removeRemotePlayer(id);
    pendingRemoteCarry.clear();
    console.log("[MP] Disconnected", reason, details?.description || "");
    updatePlayerCount();
  });

  socket.on("serverFull", () => {
    mp.connecting = false;
    mp.serverFull = true;
    console.warn("[MP] Server full");
    updatePlayerCount();
  });

  socket.on("sessionReplaced", () => {
    mp.sessionReplaced = true;
    updatePlayerCount();
  });

  socket.on("seedMismatch", ({ seed }) => {
    const parsedSeed = Number(seed);
    if (!Number.isFinite(parsedSeed)) return;
    rememberServerSeed(parsedSeed);
    const params = new URLSearchParams(window.location.search);
    params.set("seed", (parsedSeed >>> 0).toString(16).padStart(6, "0"));
    window.location.search = params.toString();
  });

  socket.on("welcome", ({ id, team, spawn, snapshot, rockets, rocketCooldownMs }) => {
    console.log(`[MP] Joined as ${team}`);
    mp.team = team;
    mp.race = snapshot.race || null;
    stormSystem.set(snapshot.storm);
    harvester.set(snapshot.harvester);
    // If server has a canonical seed and ours differs, reload with correct seed
    if (snapshot.seed && snapshot.seed !== MAP_SEED) {
      rememberServerSeed(snapshot.seed);
      const params = new URLSearchParams(window.location.search);
      params.set("seed", snapshot.seed.toString(16).padStart(6, "0"));
      window.location.search = params.toString();
      return;
    }
    if (snapshot.seed) {
      rememberServerSeed(snapshot.seed);
    }
    stripSeedFromUrl();
    for (const id of [...remotePlayers.keys()]) removeRemotePlayer(id);
    pendingRemoteCarry.clear();
    for (const drop of [...droppedSpicePickups]) removeDropById(drop.dropId);
    // Spawn existing players
    for (const p of snapshot.players) {
      if (p.id !== id) addRemotePlayer(p);
    }
    // Sync spice node states
    for (const node of snapshot.spiceNodes) {
      applyNetworkSpiceNodeState(node);
    }
    // Sync existing spice drops
    if (snapshot.spiceDrops) {
      for (const drop of snapshot.spiceDrops) {
        spawnDroppedSpice(drop.x, drop.z, drop.amount, drop.id);
      }
    }
    // Sync scores
    mp.scores = { ...snapshot.scores };
    state.spiceScore = snapshot.scores[team] ?? 0;
    applyNetworkWormState(snapshot.worm);
    applyNetworkWorms(snapshot.worms);
    flight.applyState(snapshot.raptors);
    patrol.reset();
    patrol.set(snapshot.patrol);
    raptorWeapons.ordnance.reset(snapshot.ordnance);
    const self = snapshot.players?.find((p) => p.id === id);
    if (self && Number.isFinite(Number(self.spiceCarry))) {
      state.spiceCarry = THREE.MathUtils.clamp(Math.floor(Number(self.spiceCarry) || 0), 0, CONFIG.spiceMaxCarry);
      setSpiceCargoVisual(player, state.spiceCarry > 0);
    }
    if (self && Number.isFinite(Number(self.spawnProtectedUntil))) {
      applySpawnProtectionFromServer(self.spawnProtectedUntil);
    }
    if (spawn && Number.isFinite(spawn.x) && Number.isFinite(spawn.z)) {
      respawnAtBase({ spawnX: spawn.x, spawnZ: spawn.z });
      state.rifleAmmo = self?.rifleAmmo ?? CONFIG.rifleCapacity;
      state.rockets = rockets ?? state.launcher.capacity;
      state.nextRocketAt = performance.now() + (rocketCooldownMs ?? 0);
      state.maulaLoaded = (self?.darts ?? 4) > 0;
      state.maulaReserveAmmo = Math.max(0, (self?.darts ?? 4) - 1);
      mp.emit("equipWeapon", { weapon: state.equippedWeapon });
      state.playerHealth = self?.health ?? CONFIG.playerMaxHealth;
      state.spiceCarry = self?.spiceCarry ?? 0;
      setSpiceCargoVisual(player, state.spiceCarry > 0);
    }

  });

  socket.on("raptorState", (list) => flight.applyState(list));
  socket.on("patrolState", patrol.set);
  socket.on("raptorBoarded", ({ id, passenger }) => flight.boarded(id, passenger));
  socket.on("thopterDelivered", ({ amount, bonus }) => showCargoDelivery(amount, bonus));
  socket.on("raptorRejected", ({ reason }) => flight.rejected(reason));
  socket.on("thopterStores", flight.applyStores);
  socket.on("thopterLaunch", raptorWeapons.ordnance.launch);
  socket.on("thopterImpact", raptorWeapons.ordnance.impact);
  socket.on("thopterImpulse", ({ id, impulse }) => flight.applyImpulse(id, impulse));
  socket.on("raptorFired", (shot) => raptorWeapons.remoteShot(shot));
  socket.on("raptorThumperDropped", (fall) => raptorWeapons.dropped(fall));
  socket.on("raptorThumperLanded", (landing) => raptorWeapons.landed(landing));
  socket.on("raptorThumperRefused", ({ reason }) => raptorWeapons.refused(reason));
  socket.on("raptorExited", exit => flight.exited(exit));
  socket.on("raptorExitRejected", () => flight.exitRejected());
  socket.on("positionCorrection", ({ x, y, z }) => {
    if (![x, y, z].every(Number.isFinite)) return;
    player.position.set(x, y, z);
    player.userData.velocity.set(0, 0, 0);
    cancelHarvest();
  });

  socket.on("playerJoined", (data) => addRemotePlayer(data));

  socket.on("playerLeft", (id) => removeRemotePlayer(id));

  socket.on("dartFired", spawnRemoteDart);

  socket.on("playerMoved", (data) => {
    const rp = remotePlayers.get(data.id);
    if (rp) {
      if (!rp.data.vehicle && data.vehicle) {
        rp.mesh.position.set(data.x, data.y, data.z);
        rp.mesh.rotation.y = data.rotY;
      }
      Object.assign(rp.data, data);
      if (Number.isFinite(Number(data.spiceCarry))) {
        setSpiceCargoVisual(rp.mesh, Number(data.spiceCarry) > 0);
      }
    }
  });

  socket.on("nodeHarvested", (nodeId) => {
    const node = spiceObjective.nodes[nodeId];
    if (node?.active) setSpiceNodeActive(node, false);
  });

  socket.on("spiceNodeSync", (node) => {
    applyNetworkSpiceNodeState(node);
  });

  socket.on("storm", next => stormSystem.set(next));
  socket.on("harvester", view => harvester.set(view));
  socket.on("raceSync", race => {
    mp.race = race;
    if (race?.phase !== "run") cancelHarvest(false);
  });

  socket.on("spiceSync", (nodes) => {
    for (const node of nodes) {
      applyNetworkSpiceNodeState(node);
    }
  });

  // ── Spice drops (server-authoritative in MP) ──
  socket.on("spiceDrop", ({ id, x, z, amount }) => {
    spawnDroppedSpice(x, z, amount, id);
  });

  socket.on("spiceDropPickedUp", ({ dropId, playerId, taken, remaining, spiceCarry }) => {
    const remainingAmount = Math.max(0, Math.floor(Number(remaining) || 0));
    if (remainingAmount > 0) {
      setDropAmountById(dropId, remainingAmount);
    } else {
      removeDropById(dropId);
    }
    if (playerId !== socket.id && Number.isFinite(Number(spiceCarry))) {
      applyNetworkCarryUpdate({ id: playerId, spiceCarry });
    }
    if (playerId === socket.id && taken > 0) {
        if (Number.isFinite(Number(spiceCarry))) {
          state.spiceCarry = THREE.MathUtils.clamp(Math.floor(Number(spiceCarry) || 0), 0, CONFIG.spiceMaxCarry);
        } else {
          state.spiceCarry = Math.min(CONFIG.spiceMaxCarry, state.spiceCarry + taken);
        }
        setSpiceCargoVisual(player, state.spiceCarry > 0);
      triggerSpicePickupNumber(taken);
      broadcastWormRadio("Spice recovered from fallen warrior.");
    }
  });

  socket.on("spiceDropExpired", (dropId) => {
    removeDropById(dropId);
  });

  socket.on("scoreUpdate", (scores) => {
    if (scores && typeof scores === "object") mp.scores = { ...scores };
    if (mp.team && typeof scores?.[mp.team] === "number") {
      state.spiceScore = scores[mp.team];
    }
  });

  socket.on("playerCarryUpdated", applyNetworkCarryUpdate);

  socket.on("spiceDepositAccepted", applyDepositAccepted);

  socket.on("spiceDepositRejected", ({ spiceCarry }) => {
    if (Number.isFinite(Number(spiceCarry))) {
      state.spiceCarry = THREE.MathUtils.clamp(Math.floor(Number(spiceCarry) || 0), 0, CONFIG.spiceMaxCarry);
      setSpiceCargoVisual(player, state.spiceCarry > 0);
    }
  });

  socket.on("wormSync", (wormState) => {
    applyNetworkWormState(wormState);
  });

  socket.on("wormsSync", applyNetworkWorms);

  socket.on("wormRide", (data) => {
    if (data) applyNetworkWormRide(data, socket.id);
  });

  socket.on("wormJolt", applyNetworkWormJolt);

  socket.on("wormAte", (data) => {
    if (data && data.riderId === socket.id) noteWormFed(Number(data.gain) || 0);
  });

  socket.on("wormStrike", applyNetworkWormStrike);

  socket.on("wormDevourStart", (data) => {
    if (!data?.target) return;
    const local = data.victimId === socket.id;
    const rp = remotePlayers.get(data.victimId);
    if (!local && (!rp?.dead || rp.lost || rp.deathKind !== "worm")) return;

    // A spectator's interpolated position can trail a running victim by several metres.
    // Start both bodies at the strike position. Only the victim gets the devour camera.
    const figure = local ? player : rp.mesh;
    const { start, target } = data;
    if (start && [start.x, start.y, start.z].every(Number.isFinite)) {
      figure.position.copy(start);
      if (Number.isFinite(start.rotY)) figure.rotation.y = start.rotY;
    }
    if (local) startNetworkWormDevour(data);
    else startDeath(figure, "worm", { from: new THREE.Vector3(target.x, 0, target.z) });
  });

  socket.on("wormConsumedThumper", () => {
    if (!thumper.active) return;
    setThumperActive(false);
    broadcastWormRadio("Worm consumed the thumper.");
  });

  socket.on("rifleAmmo", rounds => { state.rifleAmmo = rounds; });
  socket.on("rocketAmmo", ({ rounds, cooldownMs }) => {
    state.rockets = rounds;
    state.nextRocketAt = performance.now() + cooldownMs;
  });
  socket.on("holtzmanDetonation", result => showReaction(result, result.from === socket.id));

  socket.on("playerDamaged", ({ id, health, attackerId, attackType, damage, shieldPierced }) => {
    if (attackType === "knife" && !shieldPierced && attackerId !== socket.id) { // our own cuts bleed as they land
      const body = id === socket.id ? player : remotePlayers.get(id)?.mesh;
      const blade = remotePlayers.get(attackerId)?.mesh;
      if (body && blade) spillBlood(bodyCenter(body, new THREE.Vector3()), new THREE.Vector3().subVectors(body.position, blade.position).setY(0).normalize());
    }
    if (id === socket.id) {
      const prevHealth = state.playerHealth;
      state.playerHealth = health;
      if (shieldPierced) {
        state.shieldFlash = 1;
        sfx.shieldToggle.play({ volumeMultiplier: 0.78, playbackRate: 1.32 });
      }
      const tookDamage = prevHealth - health;
      if (tookDamage > 0) {
        const poisonTickLikely = state.playerPoisonTimer > 0
          && tookDamage <= Math.max(5, CONFIG.maulaPoisonDamagePerSecond * 1.5);
        if (poisonTickLikely) {
          state.damageFlashTimer = Math.max(state.damageFlashTimer, 0.14);
        } else {
          state.damageFlashTimer = Math.max(state.damageFlashTimer, 0.24);
          state.directHitNoticeTimer = Math.max(state.directHitNoticeTimer, 0.24);
        }
      }
    } else {
      const rp = remotePlayers.get(id);
      if (rp) {
        const prevHealth = typeof rp.data.health === "number" ? rp.data.health : health;
        const dealtDamage = Math.max(0, prevHealth - health);
        rp.data.health = health;
        rp.hitFlash = 1.0;
        if (shieldPierced) {
          rp._shieldBlockFlash = Math.max(rp._shieldBlockFlash || 0, 1.0);
          if (attackerId === socket.id) {
            knifeImpact.copy(rp.mesh.position).y += 2.3;
            triggerKnifeImpact(knifeImpact, tempKnifeDir.set(0, 1, 0), { shielded: true });
            sfx.hitSoft.play({});
          }
        }
        // Keep local impact effects immediate. Only count damage accepted by the server.
        const confirmed = damage ?? dealtDamage;
        if (attackerId === socket.id && confirmed > 0) {
          if (attackType === "lasgun") {
            rp.laserDamage = (rp.laserDamage || 0) + confirmed;
            if (rp.laserDamage >= 10 || health <= 0) {
              triggerDamageNumberAtPosition(rp.mesh.position, rp.laserDamage);
              rp.laserDamage = 0;
            }
          } else {
            triggerDamageNumberAtPosition(rp.mesh.position, confirmed, false, attackType === "poison");
          }
        }
      }
    }
  });

  // from: where a blast or a round came from. aboard: they went with their aircraft, so there is no body.
  socket.on("playerKilled", ({ id, killerId, attackType, from, aboard }) => {
    const origin = from ?? (killerId === socket.id ? player.position : remotePlayers.get(killerId)?.mesh.position);
    if (id === socket.id) {
      if (killerId === "worm") {
        if (attackType === "crush") startWormCrush(aboard);
        return; // a bite waits for wormDevourStart
      }
      // Server broadcasts spiceDrop to all clients — don't spawn locally
      state.spiceCarry = 0;
      setSpiceCargoVisual(player, false);
      cancelHarvest();
      state.shieldActive = false;
      state.playerPoisonTimer = 0;
      state.pvpDead = true;
      state.pvpDeathTimer = 3.0;
      if (!aboard) {
        startDeath(player, attackType, {
          from: killerId === id && !from ? null : origin, velocity: player.userData.velocity,
          way: attackType === "storm" ? stormSystem.wind(player.position) : null,
        });
      }
      broadcastWormRadio("You were killed!");
    } else {
      const rp = remotePlayers.get(id);
      if (rp) {
        rp.hitFlash = 2.0;
        rp.dead = true;
        rp.lost = aboard === true;
        rp.deathKind = attackType;
        // Wait for wormDevourStart, which carries this worm's mouth and the victim's position.
        if (!aboard && attackType !== "worm") {
          const speed = rp.walkSpeed ?? 0, yaw = rp.mesh.rotation.y;
          startDeath(rp.mesh, attackType, {
            from: killerId === id && !from ? null : origin,
            velocity: { x: Math.sin(yaw) * speed, y: 0, z: Math.cos(yaw) * speed },
            way: attackType === "storm" ? stormSystem.wind(rp.mesh.position) : null,
          });
        }
      }
      if (killerId === socket.id) {
        broadcastWormRadio("Target eliminated.");
        state.hitMarkerTimer = 0.4;
      }
    }
  });

  socket.on("deathEvent", ({ message }) => {
    pushKillFeedMessage(message);
  });

  socket.on("playerPoisoned", ({ id, duration }) => {
    const seconds = Number(duration);
    if (id === socket.id) {
      if (Number.isFinite(seconds) && seconds <= 0) {
        state.playerPoisonTimer = 0;
      } else {
        state.playerPoisonTimer = Math.max(state.playerPoisonTimer, seconds || CONFIG.maulaPoisonDuration);
      }
    }
    const rp = remotePlayers.get(id);
    if (rp) rp.poisonTimer = Number.isFinite(seconds) ? Math.max(0, seconds) : CONFIG.maulaPoisonDuration;
  });

  socket.on("shieldBlocked", ({ targetId, attackType }) => {
    const rp = remotePlayers.get(targetId);
    if (rp) {
      knifeImpact.copy(rp.mesh.position);
      if (attackType === "knife") knifeImpact.y += 2.3;
      triggerRemoteShieldBlockFeedback(rp, knifeImpact);
    } else sfx.shieldToggle.play({ volumeMultiplier: 1.05, playbackRate: 1.28 });
  });

  socket.on("playerRespawned", ({ newRound, id, spawn, protectedUntil, spiceCarry, worldTime, darts }) => {
    const rp = remotePlayers.get(id);
    if (rp) {
      endDeath(rp.mesh);
      if (spawn && Number.isFinite(spawn.x) && Number.isFinite(spawn.z)) {
        rp.data.x = spawn.x;
        rp.data.z = spawn.z;
        rp.data.y = sampleGroundHeight(spawn.x, spawn.z);
        rp.mesh.position.set(rp.data.x, rp.data.y, rp.data.z);
      }
      if (Number.isFinite(Number(protectedUntil))) {
        rp.data.spawnProtectedUntil = Number(protectedUntil);
      }
      if (Number.isFinite(Number(spiceCarry))) {
        rp.data.spiceCarry = THREE.MathUtils.clamp(Math.floor(Number(spiceCarry) || 0), 0, CONFIG.spiceMaxCarry);
      }
      rp.data.health = 100; rp.hitFlash = 0; rp.dead = false; rp.lost = false;
      rp.poisonTimer = 0;
      rp.deathKind = null;
      rp.mesh.visible = true;
      rp.mesh.rotation.x = 0; rp.laserDamage = 0;
    }
    if (id === socket.id) {
      if (typeof worldTime === "number" && Number.isFinite(worldTime)) {
        state.serverWorldTimeBase = worldTime;
        state.serverWorldTimeStamp = performance.now() * 0.001;
      }
      applySpawnProtectionFromServer(protectedUntil);
      if (Number.isFinite(Number(spiceCarry))) {
        state.spiceCarry = THREE.MathUtils.clamp(Math.floor(Number(spiceCarry) || 0), 0, CONFIG.spiceMaxCarry);
        setSpiceCargoVisual(player, state.spiceCarry > 0);
      }
      const wasWormDeath = state.wormCrushed || isLocalWormDeathPhase();
      if (wasWormDeath) {
        state.wormRecoveryTimer = CONFIG.wormDevourMessageDuration;
      }
      if (newRound) {
        raptorWeapons.ordnance.reset();
        setThumperActive(false);
        climbing.reset();
        flight.forceExit();
        state.signLevel = state.noiseLevel = 0;
        state.shieldCharge = state.lasgunCharge = 1;
        state.depositToastTimer = 0;
        ui.depositToast.classList.remove("show");
      }
      cancelHarvest();
      state.shieldActive = false;
      state.wormPhase = "idle";
      state.wormTimer = 0;
      state.wormCooldown = state.wormNetCooldown;
      state.wormShake = 0;
      state.pvpDead = false;
      state.lostWithCraft = false;
      player.visible = true;
      state.pvpDeathTimer = 0;
      player.rotation.x = 0;
      state.damageFlashTimer = 0;
      state.directHitNoticeTimer = 0;
      state.playerPoisonTimer = 0;
      if (spawn && Number.isFinite(spawn.x) && Number.isFinite(spawn.z)) {
        respawnAtBase({ spawnX: spawn.x, spawnZ: spawn.z, applyMaulaLoadout: true });
      } else {
        respawnAtBase({ applyMaulaLoadout: true });
      }
      if (Number.isFinite(Number(darts))) {
        state.maulaLoaded = darts > 0;
        state.maulaReserveAmmo = Math.max(0, darts - 1);
      }
    }
  });
}
