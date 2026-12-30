const { createServer } = require("http");
const { Server } = require("socket.io");
const World = require("./world");
const Rules = require("./game-rules");
const Tuning = require("./tuning");
const Race = require("./race");
const Storm = require("./storm");
const Harvester = require("./harvester");
const crypto = require("node:crypto");
const staticFiles = require("./static-files");
const { createVehicles } = require("./vehicles");
const Kit = require("./client/thopter-kit");
const Patrol = require("./client/patrol");
const City = require("./city-collision");
const { createRaptorWeapons } = require("./raptor-weapons");

const PORT = process.env.PORT || 3001;
const HOST = process.env.HOST || "127.0.0.1";
const SPICE_RESPAWN_SECONDS = Tuning.spiceRespawnDuration;
const SPICE_SMALL_YIELD_MIN = Tuning.spiceSmallYieldMin;
const SPICE_SMALL_YIELD_MAX = Tuning.spiceSmallYieldMax;
const SPICE_PLUME_YIELD_MIN = Tuning.spicePlumeYieldMin;
const SPICE_PLUME_YIELD_MAX = Tuning.spicePlumeYieldMax;
const SPICE_DECAY_SECONDS = Tuning.spiceDecayDuration;          // seconds after first harvest before node auto-depletes
const SPICE_MAX_CARRY = Tuning.spiceMaxCarry;
const SPICE_TUTORIAL_NODE_ID = Tuning.spiceTutorialNodeId;
const SPICE_TUTORIAL_YIELD_MIN = Tuning.spiceTutorialYieldMin;
const SPICE_TUTORIAL_YIELD_MAX = Tuning.spiceTutorialYieldMax;
const MAX_PLAYERS = 20;
const SESSION_RESTORE_MS = 30000;        // reconnect window that keeps position, health and carried spice
const SESSION_EXPIRY_MS = 60 * 60 * 1000;
const WORM_TICK_MS = 100;
const WORLD_SIZE = World.CONFIG.worldSize;
const WORLD_HALF = WORLD_SIZE * 0.5;
const PLAYER_SPEED = Tuning.playerSpeed;
const PLAYER_RUN_MULTIPLIER = Tuning.playerRunMultiplier;
const PLAYER_MAX_RUN_SPEED = PLAYER_SPEED * PLAYER_RUN_MULTIPLIER;
const POISON_DPS = Tuning.maulaPoisonDamagePerSecond;
const POISON_DURATION = Tuning.maulaPoisonDuration;
const SPAWN_PROTECTION_SECONDS = 1.0;
const PLAYER_SPAWN_CENTER_X = World.CONFIG.playerStart.x;
const PLAYER_SPAWN_CENTER_Z = World.CONFIG.playerStart.z;
const PLAYER_SPAWN_RADIUS = 18;
const PLAYER_SPAWN_MIN_SEPARATION = 6;
const SPICE_DEPOT_OFFSET_Z = -10;
function baseFor(team) {
  return World.CONFIG.bases[team] || World.CONFIG.bases.fremen;
}
const SPICE_DEPOSIT_RADIUS = Tuning.spiceDepositRadius;
const SPICE_DEPOSIT_SERVER_PADDING = 2.5;
const NPC_SPICE_DROP_AMOUNT = 1;
const NPC_SPICE_DROP_MAX_DISTANCE = 240;
const DEFAULT_MAP_SEED = Math.floor(Math.random() * 0x1000000) >>> 0;
const SERVER_START_MS = Date.now();

const mulberry32 = World.mulberry32;

function randomRange(min, max, rand = Math.random) {
  return min + ((max - min) * rand());
}

function parseMapSeed(value) {
  if (!["string", "number"].includes(typeof value)) return null;
  const raw = String(value).trim();
  if (!raw) return null;

  let parsed = NaN;
  if (/^0x[0-9a-f]+$/i.test(raw)) {
    parsed = Number.parseInt(raw, 16);
  } else if (/^[0-9a-f]{6,8}$/i.test(raw) && /[a-f]/i.test(raw)) {
    parsed = Number.parseInt(raw, 16);
  } else if (/^\d+$/.test(raw)) {
    parsed = Number.parseInt(raw, 10);
  }

  if (!Number.isFinite(parsed)) return null;
  return (parsed >>> 0) & 0xFFFFFF;
}

const MAP_SEED = parseMapSeed(process.env.MAP_SEED) ?? DEFAULT_MAP_SEED;
const terrain = World.createTerrain(MAP_SEED);
terrain.city = World.CONFIG.arrakeen;
const initialNodes = World.initialNodes(MAP_SEED, terrain);

function rollSpiceYield(type, nodeId, cycle = 0) {
  const seed = (
    (MAP_SEED ^ 0x53a9b1df)
    + ((nodeId + 1) * 0x9e3779b9)
    + (cycle * 0x85ebca6b)
  ) >>> 0;
  const rand = mulberry32(seed);
  const min = type === "plume" ? SPICE_PLUME_YIELD_MIN : SPICE_SMALL_YIELD_MIN;
  const max = type === "plume" ? SPICE_PLUME_YIELD_MAX : SPICE_SMALL_YIELD_MAX;
  return Math.floor(randomRange(min, max + 1, rand));
}

function rollTutorialSpiceYield(cycle = 0) {
  const seed = ((MAP_SEED ^ 0x2b7e6a11) + (cycle * 0x85ebca6b)) >>> 0;
  const rand = mulberry32(seed);
  return Math.floor(randomRange(SPICE_TUTORIAL_YIELD_MIN, SPICE_TUTORIAL_YIELD_MAX + 1, rand));
}

const WORM_CFG = {
  noisePressureSpawnThreshold: Tuning.wormNoisePressureSpawnThreshold,
  noisePressureRise: Tuning.wormNoisePressureRise,
  noisePressureDecay: Tuning.wormNoisePressureDecay,
  hotspotMinIntensity: Tuning.wormHotspotMinIntensity,
  spawnMinDistance: Tuning.wormSpawnMinDistance,
  spawnMaxDistance: Tuning.wormSpawnMaxDistance,
  inboundSpeed: Tuning.wormInboundSpeed,
  huntingSpeed: Tuning.wormHuntingSpeed,
  retreatSpeed: Tuning.wormRetreatSpeed,
  steering: Tuning.wormSteering,
  retreatSteering: Tuning.wormRetreatSteering,
  attackTriggerDistance: Tuning.wormAttackTriggerDistance,
  offMapTravelDistance: Tuning.wormOffMapTravelDistance,
  // Riding: a player who reaches the travelling worm can mount and steer it.
  mountRange: Tuning.wormMountRange, mountBodyRange: Tuning.wormMountBodyRange,
  retreatSlowSeconds: 10, // the worm leaves a breach slowly: the window to run in and mount
  rideMaxSeconds: Tuning.wormRideDuration,
  retreatMinSeconds: 5,
  retreatMaxSeconds: 18,
  retreatClearDistance: 420,
  inboundDuration: 2.2,
  warningDuration: Tuning.wormWarningDuration,
  breachDuration: Tuning.wormBreachDuration,
  strikeDelay: Tuning.wormStrikeDelay,
  strikeWindow: Tuning.wormStrikeWindow,
  devourDuration: Tuning.wormDevourDuration,
  recoverDuration: 2.0,
  cooldownDuration: Tuning.wormCooldownDuration,
  killRadius: Tuning.wormKillRadius,
  mawRadius: Tuning.wormMawRadius, // the mouth itself stays deadly for the whole breach
  attackMinSign: Tuning.wormAttackMinSign,
  warningSignFloor: Tuning.wormWarningSignFloor,
  warningRadius: Tuning.wormWarningRadius,
  leadDistance: Tuning.wormLeadDistance,
  targetTrackSharpness: 4.6,
  targetLockProgress: Tuning.wormTargetLockProgress, // after this share of the warning the circle stops moving
  pullRadius: Tuning.wormPullRadius,
  pullWarningStrength: Tuning.wormPullWarningStrength,
  pullBreachStrength: Tuning.wormPullBreachStrength,
  shieldHotspotBonus: Tuning.shieldHotspotBonus,
  maxNoiseHotspots: 32,
};

// ── Game state ────────────────────────────────────────────────────────────────

const players = new Map(); // socketId → playerState
const playerSessions = new Map(); // playerToken -> { name, team, socketId, lastSeen }
const socketSessionTokens = new Map(); // socketId -> playerToken

// Spice nodes: server owns active state, remaining yield, type, and respawn timers.
// The server owns patch positions and clients render the coordinates in snapshots.
function freshNodes() {
  return initialNodes.map(node => {
    const tutorial = node.id === SPICE_TUTORIAL_NODE_ID || node.id === 1;
    const reserved = node.type === "plume";
    const totalYield = tutorial ? rollTutorialSpiceYield(0) : rollSpiceYield(node.type, node.id, 0);
    return {
      ...node, tutorial, reserved, active: !reserved, totalYield, remaining: totalYield,
      respawnTimer: 0, decayTimer: -1, respawnCount: 0,
    };
  });
}

let spiceNodes = freshNodes();
let race = null;

const spiceDrops = new Map(); // dropId → { x, z, amount, timer }
let nextDropId = 1;
const SPICE_DROP_LIFETIME = 15; // seconds before drop sinks and disappears

const scores = { fremen: 0, harkonnen: 0 };
const noiseHotspots = [];
const worm = {
  position: { x: 0, z: 0 },
  velocity: { x: 0, z: 0 },
  state: "off_map",
  phase: "idle",
  timer: 0,
  cooldown: 0,
  noisePressure: 0,
  target: { x: 0, z: 0 },
	  targetHotspot: null,
  targetVelocity: { x: 0, z: 0 },
	  targetSource: null,
	  targetOwnerId: null,
	  lastSpawnTime: -Infinity,
	  strikeEventSent: false,
	  strikeId: 0,
	};

// ── Helpers ───────────────────────────────────────────────────────────────────

function countTeam(team) {
  let n = 0;
  for (const p of players.values()) if (p.team === team) n++;
  return n;
}

function assignTeam() {
  return countTeam("fremen") <= countTeam("harkonnen") ? "fremen" : "harkonnen";
}

function getWorldTimeSeconds() {
  return (Date.now() - SERVER_START_MS) / 1000;
}

function surfaceAt(x, z) {
  if (World.isBedrock(terrain, x, z)) return "rock";
  return terrain.rockPatches.some(patch => Math.hypot(x - patch.x, z - patch.z) <= patch.radius) ? "rock" : "sand";
}

function sanitizePlayerName(raw) {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/\s+/g, " ")
    .replace(/[^\w .'-]/g, "")
    .trim()
    .slice(0, 24);
}

function sanitizePlayerToken(raw) {
  if (typeof raw !== "string") return "";
  const token = raw.trim().slice(0, 64);
  if (!/^[a-z0-9_-]{12,64}$/i.test(token)) return "";
  return token;
}

function fallbackPlayerName(socketId, playerToken = "") {
  const stableSuffix = playerToken
    ? playerToken.slice(-4).toUpperCase()
    : String(socketId).slice(-4).toUpperCase();
  return `Pilgrim-${stableSuffix}`;
}

function pickPlayerSpawnPoint(excludeId = null, team = "fremen") {
  const base = baseFor(team);
  const others = [];
  for (const p of players.values()) {
    if (!p || p.id === excludeId || p.health <= 0) continue;
    others.push(p);
  }

  const minSeparationSq = PLAYER_SPAWN_MIN_SEPARATION * PLAYER_SPAWN_MIN_SEPARATION;
  let best = null;
  let bestScore = -Infinity;
  const attempts = 24;

  for (let i = 0; i < attempts; i += 1) {
    // Face the starter from the open side of the plateau. Leave clearance
    // around the bank for the spawning player's camera and returning couriers.
    const angle = i === 0 ? 0 : (Math.random() - 0.5) * Math.PI;
    const dist = i === 0 ? 14 : Math.sqrt(Math.random()) * PLAYER_SPAWN_RADIUS;
    const x = clampToPlayableBounds(base.x + (Math.cos(angle) * dist));
    const z = clampToPlayableBounds(base.z + (Math.sin(angle) * dist));
    if (Math.hypot(x - base.x, z - base.z - SPICE_DEPOT_OFFSET_Z) < 10) continue;

    let nearestSq = Infinity;
    for (const p of others) {
      const d2 = dist2(x, z, p.x, p.z);
      if (d2 < nearestSq) nearestSq = d2;
    }
    if (!Number.isFinite(nearestSq)) nearestSq = minSeparationSq;

    const score = nearestSq + (Math.random() * 0.0001);
    if (score > bestScore) {
      bestScore = score;
      best = { x, z };
    }
    if (nearestSq >= minSeparationSq) break;
  }

  return best || { x: base.x, z: base.z };
}

function getWorldSnapshot() {
  return {
    players: [...players.values()].map(publicPlayer),
    spiceNodes,
    race,
    spiceDrops: [...spiceDrops.values()],
    scores,
    seed: MAP_SEED,
    raptors: vehicles.state(),
    patrol: patrol.snapshot(),
    ordnance: raptorWeapons.snapshot(),
    worm: {
      position: { ...worm.position },
      velocity: { ...worm.velocity },
      state: worm.state,
      phase: worm.phase,
      timer: worm.timer,
      cooldown: worm.cooldown,
      noisePressure: worm.noisePressure,
      target: { ...worm.target },
      targetHotspot: worm.targetHotspot ? { ...worm.targetHotspot } : null,
      worldTime: getWorldTimeSeconds(),
    },
    storm: stormState(),
    harvester: harvester ? Harvester.view(harvester) : null,
  };
}

function emitDeathEvent(victimId, killerId, cause = "combat", respawnSeconds = 3) {
  const victim = players.get(victimId);
  const killer = players.get(killerId);
  const victimName = victim?.name || `Player-${String(victimId).slice(-4)}`;
  const killerName = killerId === "worm"
    ? "Worm"
    : (killer?.name || `Player-${String(killerId).slice(-4)}`);
  const message = killerId === "worm"
    ? `${victimName} was devoured by the worm`
    : cause === "fall"
      ? `${victimName} fell to their death`
    : cause === "storm"
      ? `${victimName} was lost in the storm`
    : cause === "patrol"
      ? `${victimName} was shot down by a Harkonnen patrol`
    : cause === "crash"
      ? `${victimName} went down with their Raptor Scout`
    : cause === "ram"
      ? `${victimName} died in a mid-air collision`
      : `${victimName} was killed by ${killerName}`;
  console.log(`[death] ${message} (${cause})`);
  io.emit("deathEvent", {
    victimId,
    killerId,
    cause,
    victimName,
    killerName,
    message,
    respawnSeconds,
  });
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function damp(current, target, sharpness, dt) {
  return current + ((target - current) * (1 - Math.exp(-sharpness * dt)));
}

function dist2(ax, az, bx, bz) {
  const dx = ax - bx;
  const dz = az - bz;
  return (dx * dx) + (dz * dz);
}

function getPlayerSpiceCarry(player) {
  if (!player) return 0;
  return clamp(Math.floor(Number(player.spiceCarry) || 0), 0, SPICE_MAX_CARRY);
}

function setPlayerSpiceCarry(player, amount) {
  if (!player) return 0;
  player.spiceCarry = clamp(Math.floor(Number(amount) || 0), 0, SPICE_MAX_CARRY);
  if (!player.spiceCarry) player.plumeCarry = 0;
  return player.spiceCarry;
}

// The fields clients render; internal anti-cheat state (shots, budgets, timers) stays on the server.
function publicPlayer(player) {
  return {
    ...movedPayload(player),
    name: player.name,
    team: player.team,
    health: player.health,
    darts: player.darts,
    rifleAmmo: player.rifleAmmo,
    spawnProtectedUntil: player.spawnProtectedUntil,
  };
}

// What other clients see of a player's movement and visible actions.
function movedPayload(player) {
  return {
    id: player.id,
    vehicle: player.vehicle || null,
    vehicleMode: player.vehicle ? (player.vehicleMode || "landed") : null,
    raptorSupport: player.raptorSupport || null,
    x: player.x,
    y: player.y,
    z: player.z,
    rotY: player.rotY,
    spiceCarry: getPlayerSpiceCarry(player),
    equipped: player.equipped,
    climbing: Boolean(player.climbing),
    crouching: Boolean(player.crouching && !player.vehicle),
    gliding: Boolean(player.gliding),
    holstered: Boolean(player.holstered),
    aimPitch: player.aimPitch || 0,
    aimYaw: player.aimYaw ?? player.rotY,
    swing: player.swing || 0,
    shieldActive: player.shieldActive,
    beamEnd: player.beamEnd || null,
    thumper: player.thumperActive ? { x: player.thumperX, z: player.thumperZ } : null,
  };
}

function emitPlayerCarry(player, targetSocket = null) {
  if (!player) return;
  const payload = { id: player.id, spiceCarry: getPlayerSpiceCarry(player) };
  if (targetSocket) {
    targetSocket.emit("playerCarryUpdated", payload);
  } else {
    io.emit("playerCarryUpdated", payload);
    io.emit("playerMoved", movedPayload(player));
  }
}

function isPlayerNearSpiceDepot(player) {
  if (!player) return false;
  const radius = SPICE_DEPOSIT_RADIUS + SPICE_DEPOSIT_SERVER_PADDING;
  const base = baseFor(player.team);
  return dist2(player.x, player.z, base.x, base.z + SPICE_DEPOT_OFFSET_Z) <= radius * radius;
}

function isInsideWorldBounds(x, z, padding = 0) {
  const halfWorld = WORLD_HALF - padding;
  return x >= -halfWorld && x <= halfWorld && z >= -halfWorld && z <= halfWorld;
}

function clampToPlayableBounds(value) {
  return clamp(value, -WORLD_HALF + 10, WORLD_HALF - 10);
}

function pushNoiseHotspot(kind, x, z, strength = 1, opts = {}) {
  const ttl = Math.max(0.05, Number(opts.ttl ?? 4));
  const hotspot = {
    kind: String(kind || "generic"),
    x: Number(x) || 0,
    z: Number(z) || 0,
    baseStrength: clamp(Number(strength) || 0, 0, 1),
    signLevel: clamp(Number(opts.signLevel) || 0.5, 0, 1),
    radius: Math.max(1, Number(opts.radius) || 120),
    ttl,
    maxTtl: ttl,
  };
  noiseHotspots.push(hotspot);
  if (noiseHotspots.length > WORM_CFG.maxNoiseHotspots) {
    noiseHotspots.splice(0, noiseHotspots.length - WORM_CFG.maxNoiseHotspots);
  }
  return hotspot;
}

function getNoiseKindWeight(kind) {
  switch (kind) {
    case "atomic_holtzman": return 1.15;
    case "thumper": return 1.05;
    case "spice_blow": return 0.92;
    case "battle": return 0.86;
    case "gunfire": return 0.9;
    default: return 1.0;
  }
}

function getPlayerClusterCenter() {
  if (players.size === 0) return { x: 0, z: 0 };
  let sx = 0;
  let sz = 0;
  let n = 0;
  for (const p of players.values()) {
    if (p.health <= 0) continue;
    sx += p.x;
    sz += p.z;
    n += 1;
  }
  return n > 0 ? { x: sx / n, z: sz / n } : { x: 0, z: 0 };
}

function getNearestTrackedPlayerDistance(x, z) {
  let best = Infinity;
  for (const p of players.values()) {
    if (p.health <= 0) continue;
    const distance = Math.sqrt(dist2(x, z, p.x, p.z));
    if (distance < best) best = distance;
  }
  return best;
}

function setWormTargetHotspot(target) {
  if (!target) {
    worm.targetHotspot = null;
    worm.targetSource = null;
    worm.targetOwnerId = null;
    return;
  }
  worm.targetHotspot = {
    x: Number(target.x) || 0,
    z: Number(target.z) || 0,
  };
  worm.targetVelocity.x = worm.targetVelocity.z = 0;
  worm.targetSource = target.source || null;
  worm.targetOwnerId = target.ownerId || null;
}

function trackWormTargetHotspot(target, dt) {
  if (!target) return;
  if (!worm.targetHotspot) {
    setWormTargetHotspot(target);
    return;
  }
  const fromX = worm.targetHotspot.x, fromZ = worm.targetHotspot.z;
  worm.targetHotspot.x = damp(worm.targetHotspot.x, target.x, WORM_CFG.targetTrackSharpness, dt);
  worm.targetHotspot.z = damp(worm.targetHotspot.z, target.z, WORM_CFG.targetTrackSharpness, dt);
  // How fast the target is moving, for choosing and aiming a lunge.
  if (dt > 0) {
    worm.targetVelocity.x = damp(worm.targetVelocity.x, (worm.targetHotspot.x - fromX) / dt, 6, dt);
    worm.targetVelocity.z = damp(worm.targetVelocity.z, (worm.targetHotspot.z - fromZ) / dt, 6, dt);
  }
  worm.targetSource = target.source || worm.targetSource || null;
  worm.targetOwnerId = target.ownerId || worm.targetOwnerId || null;
}

function getLockedThumperHotspot() {
  if (worm.targetSource !== "thumper" || !worm.targetOwnerId) return null;
  const owner = players.get(worm.targetOwnerId);
  if (!owner?.thumperActive) return null;
  const thStrength = clamp(0.52 + (0.48 * (owner.thumperSignal || 0)), 0, 1);
  return {
    x: owner.thumperX ?? owner.x,
    z: owner.thumperZ ?? owner.z,
    strength: clamp(thStrength * getNoiseKindWeight("thumper"), 0, 1),
    signLevel: thStrength,
    source: "thumper",
    ownerId: owner.id,
  };
}

function getLockedAtomicHotspot() {
  if (worm.targetSource !== "atomic_holtzman" || !worm.targetHotspot) return null;
  if (worm.state === "retreat" || worm.state === "off_map") return null;
  return {
    x: worm.targetHotspot.x,
    z: worm.targetHotspot.z,
    strength: 1,
    signLevel: 1,
    source: "atomic_holtzman",
  };
}

function pickWormTargetForPlayer(p) {
  const speed = Math.hypot(p.vx || 0, p.vz || 0);
  let dirX = 0;
  let dirZ = 0;
  if (speed > 0.5) {
    dirX = (p.vx || 0) / speed;
    dirZ = (p.vz || 0) / speed;
  }
  const leadDistance = WORM_CFG.leadDistance
    * clamp(speed / Math.max(0.001, PLAYER_MAX_RUN_SPEED), 0, 1);
  return {
    x: clampToPlayableBounds((p.x || 0) + (dirX * leadDistance)),
    z: clampToPlayableBounds((p.z || 0) + (dirZ * leadDistance)),
  };
}

function spawnWormOutsideCluster(target, worldTime) {
  if (!target) return false;
  const originX = Number.isFinite(target.x) ? target.x : 0;
  const originZ = Number.isFinite(target.z) ? target.z : 0;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const angle = Math.random() * Math.PI * 2;
    const distance = WORM_CFG.spawnMinDistance
      + (Math.random() * (WORM_CFG.spawnMaxDistance - WORM_CFG.spawnMinDistance));
    const x = originX + (Math.cos(angle) * distance);
    const z = originZ + (Math.sin(angle) * distance);
    worm.position.x = x;
    worm.position.z = z;
    worm.velocity.x = 0;
    worm.velocity.z = 0;
    worm.state = "inbound";
    worm.lastSpawnTime = worldTime;
    setWormTargetHotspot(target);
    return true;
  }
  return false;
}

function steerWormTowards(target, speed, steering, dt) {
  if (!target) return Infinity;
  const desiredX = target.x - worm.position.x;
  const desiredZ = target.z - worm.position.z;
  const distance = Math.hypot(desiredX, desiredZ);
  if (distance > 0.001) {
    const scale = speed / distance;
    const vx = desiredX * scale;
    const vz = desiredZ * scale;
    const alpha = 1 - Math.exp(-steering * dt);
    worm.velocity.x += (vx - worm.velocity.x) * alpha;
    worm.velocity.z += (vz - worm.velocity.z) * alpha;
  } else {
    const decay = Math.exp(-steering * dt);
    worm.velocity.x *= decay;
    worm.velocity.z *= decay;
  }
  worm.position.x += worm.velocity.x * dt;
  worm.position.z += worm.velocity.z * dt;
  recordWormTrail();
  return distance;
}

// Where the body lies behind the head: a point every body segment, the worm's length back.
const wormTrail = [];
function recordWormTrail() {
  const lead = wormTrail[0];
  const gap = lead ? Math.hypot(worm.position.x - lead.x, worm.position.z - lead.z) : Infinity;
  if (gap > 180) wormTrail.length = 0; // the worm went under and came up elsewhere
  if (gap < Tuning.wormBodySpacing) return;
  wormTrail.unshift({ x: worm.position.x, z: worm.position.z });
  if (wormTrail.length > 19) wormTrail.pop();
}

// A player can mount from beside the head or from anywhere along the body.
function isPlayerInMountReach(player) {
  if (Rules.distance(player, worm.position) <= WORM_CFG.mountRange) return true;
  return wormTrail.some(point => Rules.distance(player, point) <= WORM_CFG.mountBodyRange);
}

// How far behind the head the body passes closest to the player: the seat they take.
function wormSeatFor(player) {
  let best = Infinity, seat = 0, arc = 0, prev = worm.position;
  for (const point of wormTrail) {
    arc += Rules.distance(prev, point);
    prev = point;
    const d = Rules.distance(player, point);
    if (d < best) { best = d; seat = arc; }
  }
  return clamp(seat, Tuning.wormBodySpacing, Tuning.wormSeatMax);
}

// The point on the body `seat` units behind the head.
function wormSeatPoint(seat) {
  let prev = worm.position, left = seat;
  let yaw = Math.atan2(worm.velocity.x, worm.velocity.z);
  for (const point of wormTrail) {
    const step = Rules.distance(prev, point);
    if (step > 0) yaw = Math.atan2(prev.x - point.x, prev.z - point.z);
    if (step >= left && step > 0) {
      const t = left / step;
      return { x: prev.x + ((point.x - prev.x) * t), z: prev.z + ((point.z - prev.z) * t), yaw };
    }
    left -= step;
    prev = point;
  }
  return { x: prev.x, z: prev.z, yaw };
}

function isWormMountable() {
  return worm.phase === "idle" && !worm.riderId
    && ["inbound", "hunting", "retreat"].includes(worm.state);
}

function beginWormRide(player) {
  worm.state = "ridden";
  worm.riderId = player.id;
  worm.rideTime = 0;
  worm.rideThrottle = 0;
  worm.rideSeat = wormSeatFor(player);
  const speed = Math.hypot(worm.velocity.x, worm.velocity.z);
  // Yaw uses the camera convention: forward is (-sin, -cos).
  worm.rideYaw = speed > 0.5 ? Math.atan2(-worm.velocity.x, -worm.velocity.z) : (player.rotY || 0);
  player.harvest = null;
  io.emit("wormRide", { riderId: player.id, maxSeconds: WORM_CFG.rideMaxSeconds, seat: worm.rideSeat });
}

// Ends a ride. The rider is left where they stand on the worm's back and comes down from
// there: a leap carries them clear while the worm swims on, and a worm that tires, meets rock
// or loses its rider dives where it is and sinks away under them.
function endWormRide(reason) {
  const rider = players.get(worm.riderId);
  worm.riderId = null;
  if (rider) {
    const seat = wormSeatPoint(worm.rideSeat || 0);
    const now = Date.now();
    rider.x = clampToPlayableBounds(seat.x);
    rider.z = clampToPlayableBounds(seat.z);
    rider.y = World.groundHeight(terrain, rider.x, rider.z) + Tuning.wormRiderHeight;
    rider.vx = 0;
    rider.vz = 0;
    rider.surfaceType = surfaceAt(rider.x, rider.z);
    rider.moveBudget = 3;
    rider.lastMoveAt = now;
    // They leave with the worm's speed and from its height, so allow both until they are down.
    rider.glideUntil = now + 5000;
    rider.glideFall = { y: rider.y + 10, start: now };
    io.emit("wormRide", {
      riderId: null, lastRiderId: rider.id, reason, x: rider.x, y: rider.y, z: rider.z,
      vx: worm.velocity.x, vz: worm.velocity.z,
    });
    io.emit("playerMoved", movedPayload(rider));
  } else {
    io.emit("wormRide", { riderId: null, reason });
  }
  setWormTargetHotspot(null);
  if (reason === "jump") {
    // The worm keeps going and dives once it is well clear, so it can be seen leaving.
    startWormRetreat();
    worm.retreatTime = WORM_CFG.retreatSlowSeconds;
  } else {
    worm.state = "off_map";
    worm.velocity.x = 0;
    worm.velocity.z = 0;
  }
  worm.cooldown = Math.max(worm.cooldown, 8);
}

function tickRiddenWorm(dt) {
  const rider = players.get(worm.riderId);
  if (!rider || rider.health <= 0) { endWormRide("lost"); return; }
  worm.rideTime += dt;
  if (worm.rideTime >= WORM_CFG.rideMaxSeconds) { endWormRide("spent"); return; }
  const before = { x: worm.position.x, z: worm.position.z };
  World.stepWormRide(worm, worm.rideYaw, worm.rideThrottle, dt, Tuning);
  worm.position.x = clampToPlayableBounds(worm.position.x);
  worm.position.z = clampToPlayableBounds(worm.position.z);
  // Worms cannot cross rock: reaching it throws the rider.
  if (surfaceAt(worm.position.x, worm.position.z) === "rock") {
    worm.position.x = before.x;
    worm.position.z = before.z;
    endWormRide("rock");
    return;
  }
  recordWormTrail();
  const seat = wormSeatPoint(worm.rideSeat);
  rider.x = seat.x;
  rider.z = seat.z;
  rider.y = World.groundHeight(terrain, rider.x, rider.z) + Tuning.wormRiderHeight;
  const speed = Math.hypot(worm.velocity.x, worm.velocity.z);
  rider.vx = Math.sin(seat.yaw) * speed;
  rider.vz = Math.cos(seat.yaw) * speed;
  rider.rotY = seat.yaw;
  rider.surfaceType = "rock"; // carried: makes no noise of their own
  rider.serverSign = 0;
  rider.moveTime = getWorldTimeSeconds();
  io.emit("playerMoved", movedPayload(rider));
}

function startWormRetreat() {
  const clusterCenter = getPlayerClusterCenter();
  let dirX = worm.position.x - clusterCenter.x;
  let dirZ = worm.position.z - clusterCenter.z;
  if ((dirX * dirX) + (dirZ * dirZ) < 0.001) {
    const angle = Math.random() * Math.PI * 2;
    dirX = Math.cos(angle);
    dirZ = Math.sin(angle);
  }
  const length = Math.hypot(dirX, dirZ) || 1;
  dirX = (dirX / length) * WORM_CFG.offMapTravelDistance;
  dirZ = (dirZ / length) * WORM_CFG.offMapTravelDistance;
  setWormTargetHotspot({
    x: worm.position.x + dirX,
    z: worm.position.z + dirZ,
  });
  worm.state = "retreat";
  worm.retreatTime = 0;
  worm.noisePressure = Math.min(worm.noisePressure, 0.32);
}

// How the worm comes up. The kill circle is the same size for every style, but a lunge
// keeps aiming ahead of a runner where the others settle on a spot early.
function beginWormWarning() {
  const speed = Math.hypot(worm.velocity.x, worm.velocity.z);
  const angle = Math.random() * Math.PI * 2;
  worm.breach = {
    style: World.wormAttackStyle(Math.hypot(worm.targetVelocity.x, worm.targetVelocity.z), Math.random(), Math.random(), Tuning),
    dirX: speed > 0.5 ? worm.velocity.x / speed : Math.cos(angle),
    dirZ: speed > 0.5 ? worm.velocity.z / speed : Math.sin(angle),
  };
  worm.target.x = worm.position.x;
  worm.target.z = worm.position.z;
  worm.velocity.x = 0;
  worm.velocity.z = 0;
  worm.phase = "warning";
  worm.timer = WORM_CFG.warningDuration;
  worm.strikeEventSent = false;
  worm.noisePressure *= 0.72;
}

function emitWormStrikeEvent() {
  if (worm.strikeEventSent) return;
  worm.strikeEventSent = true;
  worm.strikeId += 1;
  io.emit("wormStrike", {
    id: worm.strikeId,
    x: worm.target.x,
    z: worm.target.z,
    radius: WORM_CFG.killRadius,
    deathKind: "worm",
    worldTime: getWorldTimeSeconds(),
  });
}

function anchorWormAtStrikeTarget() {
  worm.position.x = worm.target.x;
  worm.position.z = worm.target.z;
  worm.velocity.x = 0;
  worm.velocity.z = 0;
}

function respawnPlayer(targetId, newRound = false) {
  const target = players.get(targetId);
  if (!target) return;
  const spawn = pickPlayerSpawnPoint(targetId, target.team);
  target.health = 100;
  target.x = spawn.x;
  target.z = spawn.z;
  target.y = World.groundHeight(terrain, spawn.x, spawn.z);
  target.surfaceType = surfaceAt(spawn.x, spawn.z);
  Rules.reset(target);
  if (!newRound) target.darts = 1;
  clearPlayerTransientState(target);
  grantSpawnProtection(target);
  emitPlayerCarry(target);
  io.emit("playerRespawned", {
    id: targetId, darts: target.darts, spawn, newRound,
    protectedUntil: target.spawnProtectedUntil,
    spiceCarry: getPlayerSpiceCarry(target),
    worldTime: getWorldTimeSeconds(),
  });
}

function schedulePlayerRespawn(targetId, delayMs = 3000) {
  const round = race;
  setTimeout(() => {
    if (round === race) respawnPlayer(targetId);
  }, delayMs);
}

function emitWormDevourStart(target) {
  io.emit("wormDevourStart", {
    victimId: target.id,
    target: { x: worm.target.x, z: worm.target.z },
    devourDuration: WORM_CFG.devourDuration,
    recoverDuration: WORM_CFG.recoverDuration,
    worldTime: getWorldTimeSeconds(),
  });
}

function consumePlayerThumper(player) {
  if (!player?.thumperActive) return false;
  player.thumperActive = false;
  player.thumperSignal = 0;
  player.thumperUntil = Date.now();
  io.to(player.id).emit("wormConsumedThumper");
  io.emit("deathEvent", {
    victimId: null,
    killerId: "worm",
    cause: "thumper",
    victimName: "Thumper",
    killerName: "Worm",
    message: "Worm consumed the thumper",
    respawnSeconds: 0,
  });
  return true;
}

function spawnSpiceDrop(x, z, amount, plumeCarry) {
  amount = clamp(Math.floor(Number(amount) || 0), 0, Kit.hold("raptor"));
  if (amount <= 0) return;
  const id = nextDropId++;
  spiceDrops.set(id, { id, x, z, amount, plumeCarry, timer: SPICE_DROP_LIFETIME });
  io.emit("spiceDrop", { id, x, z, amount });
}

function dropPlayerCarriedSpice(player) {
  const amount = getPlayerSpiceCarry(player);
  if (amount <= 0) return false;
  spawnSpiceDrop(player.x, player.z, amount, player.plumeCarry);
  return true;
}

function clearPlayerTransientState(player, { clearCarry = true } = {}) {
  if (!player) return;
  player.crouching = false;
  player.poisonTimer = 0;
  player.poisonAttackerId = null;
  player.shieldActive = false;
  player.beamEnd = null;
  player.harvestActive = false;
  player.harvest = null;
  player.noiseLevel = 0;
  player.signLevel = 0;
  player.vx = 0;
  player.vz = 0;
  player.moveTime = 0;
  if (clearCarry) {
    setPlayerSpiceCarry(player, 0);
  }
}

const DANGER_RECENT_DAMAGE_MS = 8000;
const DANGER_WORM_RADIUS = 70;

// True while leaving would dodge a pending death: recent damage, poison, or a worm closing in.
function isPlayerInDanger(player) {
  if (player.poisonTimer > 0) return true;
  if (Date.now() - (player.lastDamagedAt || 0) < DANGER_RECENT_DAMAGE_MS) return true;
  if (player.surfaceType !== "sand") return false;
  const wormNear = (point) => point && dist2(player.x, player.z, point.x, point.z) <= DANGER_WORM_RADIUS * DANGER_WORM_RADIUS;
  if (worm.phase === "warning" || worm.phase === "breach") return wormNear(worm.target);
  return worm.state === "hunting" && wormNear(worm.targetHotspot);
}

function grantSpawnProtection(player, seconds = SPAWN_PROTECTION_SECONDS) {
  if (!player) return;
  player.spawnProtectedUntil = getWorldTimeSeconds() + Math.max(0, Number(seconds) || 0);
}

function isSpawnProtected(player, now = getWorldTimeSeconds()) {
  if (!player) return false;
  return Number(player.spawnProtectedUntil) > now;
}

function sampleStrongestWormHotspot() {
  if (worm.phase === "devour" || worm.phase === "recover") return null;
  let strongest = null;

  const consider = (x, z, rawStrength, signLevel, source, radius = Infinity, ownerId = null) => {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    let falloff = 1;
    if (Number.isFinite(radius)) {
      const nearestPlayerDistance = getNearestTrackedPlayerDistance(x, z);
      if (!Number.isFinite(nearestPlayerDistance)) return;
      falloff = clamp(1 - (nearestPlayerDistance / Math.max(1, radius)), 0, 1);
      if (falloff <= 0) return;
    }
    const strength = clamp(rawStrength * falloff, 0, 1);
    if (strength < WORM_CFG.hotspotMinIntensity) return;
    if (strongest && strongest.strength >= strength) return;
    strongest = {
      x, z,
      strength,
      signLevel: clamp(signLevel * falloff, 0, 1),
      source,
      ownerId,
    };
  };

  // Thumpers from all players (highest priority engineered lure)
  for (const p of players.values()) {
    if (!p.thumperActive) continue;
    const thStrength = clamp(0.52 + (0.48 * (p.thumperSignal || 0)), 0, 1);
    consider(
      p.thumperX ?? p.x,
      p.thumperZ ?? p.z,
      thStrength * getNoiseKindWeight("thumper"),
      thStrength,
      "thumper",
      260,
      p.id
    );
  }

  // Event hotspots (plume/atomic/etc)
  for (const hs of noiseHotspots) {
    const life = clamp(hs.ttl / Math.max(0.001, hs.maxTtl), 0, 1);
    const lifeScale = 0.28 + (life * 0.72);
    consider(
      hs.x,
      hs.z,
      hs.baseStrength * getNoiseKindWeight(hs.kind) * lifeScale,
      hs.signLevel * lifeScale,
      hs.kind,
      hs.radius
    );
  }

  // Player actor noise/shield on sand
  for (const p of players.values()) {
    if (p.health <= 0) continue;
    if (p.surfaceType !== "sand") continue;
    const target = pickWormTargetForPlayer(p);
    const shieldStrength = p.shieldActive
      ? clamp(Math.max(p.signLevel, (p.noiseLevel * 0.65) + WORM_CFG.shieldHotspotBonus), 0, 1)
      : 0;
    const strength = clamp(
      Math.max(
        p.signLevel,
        (p.noiseLevel * 0.65)
	          + (getPlayerSpiceCarry(p) > 0 ? 0.08 : 0)
          + (p.harvestActive ? 0.12 : 0),
        shieldStrength
      ),
      0,
      1
    );
    consider(target.x, target.z, strength, p.signLevel, "actor");
  }

  return strongest;
}

function killPlayerByWorm(target) {
  if (!target || target.health <= 0 || isSpawnProtected(target)) return;
	  target.health = 0;
	  vehicles.destroy(vehicles.craftOf(target), "worm", "worm"); // a pilot's craft is swallowed with them
	  dropPlayerCarriedSpice(target);
	  clearPlayerTransientState(target, { clearCarry: true });
	  emitPlayerCarry(target);
	  io.emit("playerDamaged", { id: target.id, health: target.health, attackerId: "worm" });
  io.emit("playerKilled", { id: target.id, killerId: "worm" });
  emitDeathEvent(
    target.id,
    "worm",
    "worm",
    (WORM_CFG.devourDuration + WORM_CFG.recoverDuration)
  );
  emitWormDevourStart(target);
  schedulePlayerRespawn(
    target.id,
    Math.round((WORM_CFG.devourDuration + WORM_CFG.recoverDuration) * 1000)
  );
}

function tickWorm(dt) {
  for (let i = noiseHotspots.length - 1; i >= 0; i -= 1) {
    noiseHotspots[i].ttl -= dt;
    if (noiseHotspots[i].ttl <= 0) noiseHotspots.splice(i, 1);
  }

  worm.cooldown = Math.max(0, worm.cooldown - dt);
  const strongestHotspot = sampleStrongestWormHotspot();
  const lockedHotspot = getLockedThumperHotspot() || getLockedAtomicHotspot();
  const hotspot = lockedHotspot || strongestHotspot;
  const hotspotStrength = strongestHotspot ? strongestHotspot.strength : 0;
  const response = hotspotStrength > worm.noisePressure
    ? WORM_CFG.noisePressureRise
    : WORM_CFG.noisePressureDecay;
  worm.noisePressure = damp(worm.noisePressure, hotspotStrength, response, dt);

  if (worm.phase === "idle" && worm.state === "ridden") {
    tickRiddenWorm(dt);
    return;
  }

  if (worm.phase === "idle") {
    const worldTime = getWorldTimeSeconds();
    if (worm.state === "off_map") {
      setWormTargetHotspot(null);
      worm.velocity.x = 0;
      worm.velocity.z = 0;
      if (
        worm.cooldown <= 0 &&
        hotspot &&
        hotspot.signLevel >= WORM_CFG.attackMinSign &&
        (worldTime - worm.lastSpawnTime) >= WORM_CFG.cooldownDuration &&
        worm.noisePressure >= WORM_CFG.noisePressureSpawnThreshold
      ) {
        spawnWormOutsideCluster(hotspot, worldTime);
      }
      return;
    }

    if (worm.state === "inbound") {
      if (hotspot) {
        trackWormTargetHotspot(hotspot, dt);
      }
      if (!worm.targetHotspot) {
        startWormRetreat();
        return;
      }
      const distance = steerWormTowards(
        worm.targetHotspot,
        WORM_CFG.inboundSpeed,
        WORM_CFG.steering * 0.8,
        dt
      );
      if (distance <= WORM_CFG.warningRadius * 1.35) {
        worm.state = "hunting";
      }
      return;
    }

    if (worm.state === "hunting") {
      if (hotspot) {
        trackWormTargetHotspot(hotspot, dt);
      } else {
        startWormRetreat();
        return;
      }
      if (!worm.targetHotspot) {
        startWormRetreat();
        return;
      }
      const distance = steerWormTowards(
        worm.targetHotspot,
        WORM_CFG.huntingSpeed,
        WORM_CFG.steering,
        dt
      );
      if (
        worm.cooldown <= 0 &&
        hotspot.signLevel >= WORM_CFG.attackMinSign &&
        distance <= WORM_CFG.attackTriggerDistance
      ) {
        beginWormWarning();
      }
      return;
    }

    if (worm.state === "retreat") {
      if (!worm.targetHotspot) {
        startWormRetreat();
      }
      steerWormTowards(
        worm.targetHotspot,
        WORM_CFG.retreatSpeed * Math.min(1, 0.12 + ((worm.retreatTime || 0) / WORM_CFG.retreatSlowSeconds)),
        WORM_CFG.retreatSteering,
        dt
      );
      // On a big map the edge can be a long way off: once the worm has put distance
      // between itself and every player it dives instead of crossing the whole desert.
      worm.retreatTime = (worm.retreatTime || 0) + dt;
      const clear = worm.retreatTime > WORM_CFG.retreatMinSeconds
        && getNearestTrackedPlayerDistance(worm.position.x, worm.position.z) > WORM_CFG.retreatClearDistance;
      if (clear || worm.retreatTime > WORM_CFG.retreatMaxSeconds
          || !isInsideWorldBounds(worm.position.x, worm.position.z, -40)) {
        worm.state = "off_map";
        worm.velocity.x = 0;
        worm.velocity.z = 0;
        setWormTargetHotspot(null);
      }
    }
    return;
  }

  if (worm.phase === "warning") {
    const warningProgress = 1 - (worm.timer / WORM_CFG.warningDuration);
    const lunge = worm.breach?.style === "lunge";
    if (lunge && hotspot && warningProgress < Tuning.wormChaseLockProgress) {
      trackWormTargetHotspot(hotspot, dt);
      if (worm.targetHotspot) {
        const aim = World.wormLeadPoint(worm.targetHotspot, worm.targetVelocity,
          worm.timer + WORM_CFG.strikeDelay + Tuning.wormChaseLeadExtra, Tuning.wormChaseLeadMax);
        if (surfaceAt(aim.x, aim.z) === "sand") {
          worm.target.x = damp(worm.target.x, aim.x, Tuning.wormChaseTrack, dt);
          worm.target.z = damp(worm.target.z, aim.z, Tuning.wormChaseTrack, dt);
        }
      }
    } else if (!lunge && hotspot && warningProgress < WORM_CFG.targetLockProgress) {
      trackWormTargetHotspot(hotspot, dt);
      if (worm.targetHotspot) {
        // Follow less and less as the lock nears, so the circle settles instead of chasing.
        const follow = WORM_CFG.targetTrackSharpness * (1 - (warningProgress / WORM_CFG.targetLockProgress));
        worm.target.x = damp(worm.target.x, worm.targetHotspot.x, follow, dt);
        worm.target.z = damp(worm.target.z, worm.targetHotspot.z, follow, dt);
      }
    }
  }

  if (worm.phase === "breach") {
    const breachElapsed = WORM_CFG.breachDuration - worm.timer;
	    const strikeActive = breachElapsed >= WORM_CFG.strikeDelay
	      && breachElapsed <= (WORM_CFG.strikeDelay + WORM_CFG.strikeWindow);
	    const mawActive = breachElapsed > (WORM_CFG.strikeDelay + WORM_CFG.strikeWindow);
	    if (strikeActive || mawActive) {
	      if (strikeActive) emitWormStrikeEvent();
	      const victims = [];
      const killRadius = strikeActive ? WORM_CFG.killRadius : WORM_CFG.mawRadius;
      const killR2 = killRadius * killRadius;
      vehicles.wormStrike(worm.target, killRadius, (x, z) => surfaceAt(x, z) === "sand");
      // A worm that comes up under the harvester takes it whole.
      if (strikeActive && harvester && harvester.phase !== "lost"
          && Harvester.aboard(harvester, worm.target.x, worm.target.z, killRadius * 0.5)) {
        Harvester.lose(harvester);
        io.emit("harvesterLost", { x: harvester.x, z: harvester.z });
      }
      for (const p of players.values()) {
        if (strikeActive && p.thumperActive && dist2(p.thumperX ?? p.x, p.thumperZ ?? p.z, worm.target.x, worm.target.z) <= killR2) {
          consumePlayerThumper(p);
        }
        if (p.health <= 0 || p.surfaceType !== "sand") continue;
        if (isSpawnProtected(p)) continue;
        if (dist2(p.x, p.z, worm.target.x, worm.target.z) <= killR2) {
          victims.push(p);
        }
      }
      if (victims.length > 0) {
        anchorWormAtStrikeTarget();
        for (const victim of victims) killPlayerByWorm(victim);
        worm.phase = "devour";
        worm.timer = WORM_CFG.devourDuration;
        return;
      }
    }
  }

  if (worm.phase === "devour" || worm.phase === "recover") {
    anchorWormAtStrikeTarget();
  }

  worm.timer = Math.max(0, worm.timer - dt);
  if (worm.timer > 0) return;

  if (worm.phase === "warning") {
    worm.phase = "breach";
    worm.timer = WORM_CFG.breachDuration;
    return;
  }
  if (worm.phase === "breach") {
    anchorWormAtStrikeTarget();
    worm.phase = "idle";
    worm.cooldown = WORM_CFG.cooldownDuration;
    startWormRetreat();
    return;
  }
  if (worm.phase === "devour") {
    anchorWormAtStrikeTarget();
    worm.phase = "recover";
    worm.timer = WORM_CFG.recoverDuration;
    return;
  }
  if (worm.phase === "recover") {
    anchorWormAtStrikeTarget();
    worm.phase = "idle";
    worm.cooldown = WORM_CFG.cooldownDuration;
    startWormRetreat();
  }
}

// ── Server tick: respawn spice nodes ─────────────────────────────────────────

function restartRace(now) {
  if (worm.riderId) endWormRide("spent");
  raptorWeapons.reset();
  patrol.clear();
  io.emit("patrolState", null);
  vehicles.reset(players.values());
  Object.assign(worm, { state: "off_map", phase: "idle", noisePressure: 0, timer: 0, cooldown: 0 });
  setWormTargetHotspot(null);
  wormTrail.length = noiseHotspots.length = 0;
  for (const id of spiceDrops.keys()) io.emit("spiceDropExpired", id);
  spiceDrops.clear();
  for (const session of playerSessions.values()) session.saved = null;
  scores.fremen = scores.harkonnen = 0;
  spiceNodes = freshNodes();
  race = players.size ? Race.start(now, race.number + 1) : null;
  io.emit("scoreUpdate", scores);
  io.emit("spiceSync", spiceNodes);
  for (const p of players.values()) {
    p.thumperActive = false;
    p.lastDamagedAt = 0;
    respawnPlayer(p.id, true);
  }
}

function tickRace() {
  if (!race) return;
  const now = getWorldTimeSeconds();
  const change = Race.advance(race, now, scores);
  if (!change) return;
  if (change === "restart") {
    restartRace(now);
  } else if (change === "open") {
    const node = spiceNodes.find(n => n.reserved);
    node.respawnCount = race.wave;
    node.totalYield = rollSpiceYield("plume", node.id, race.wave);
    node.remaining = node.totalYield;
    node.active = true;
    node.decayTimer = -1;
    pushNoiseHotspot("spice_blow", node.x, node.z, 0.82, { radius: 230, ttl: 12, signLevel: 0.76 });
    io.emit("spiceNodeSync", node);
  } else {
    for (const p of players.values()) p.harvest = null;
  }
  io.emit("raceSync", race);
}

const TICK_MS = 1000;
setInterval(() => {
  let changed = false;
  for (const node of spiceNodes) {
    if (node.reserved) continue;
    if (!node.active) {
      node.respawnTimer -= TICK_MS / 1000;
      if (node.respawnTimer <= 0) {
        node.active = true;
        node.respawnTimer = 0;
        node.decayTimer = -1;
        node.type = "small";
        node.respawnCount += 1;
        node.totalYield = node.tutorial
          ? rollTutorialSpiceYield(node.respawnCount)
          : rollSpiceYield(node.type, node.id, node.respawnCount);
        node.remaining = node.totalYield;
        Object.assign(node, World.spicePosition(MAP_SEED, node.id, node.respawnCount, node.type, spiceNodes, terrain));
        changed = true;
      }
    } else if (node.decayTimer > 0) {
      // Partially-harvested nodes decay after timeout
      node.decayTimer -= TICK_MS / 1000;
      if (node.decayTimer <= 0) {
        node.active = false;
        node.decayTimer = -1;
        node.respawnTimer = SPICE_RESPAWN_SECONDS;
        io.emit("nodeHarvested", node.id);
        changed = true;
      }
    }
  }

  if (changed) io.emit("spiceSync", spiceNodes);

  const sessionCutoff = Date.now() - SESSION_EXPIRY_MS;
  for (const [token, session] of playerSessions) {
    if (session.saved && Date.now() >= session.saved.until) {
      spawnSpiceDrop(session.saved.x, session.saved.z, session.saved.spiceCarry, session.saved.plumeCarry);
      session.saved = null;
    }
    if (!session.socketId && session.lastSeen < sessionCutoff) playerSessions.delete(token);
  }

  // Expire spice drops
  for (const [id, drop] of spiceDrops) {
    drop.timer -= TICK_MS / 1000;
    if (drop.timer <= 0) {
      spiceDrops.delete(id);
      io.emit("spiceDropExpired", id);
    }
  }
}, TICK_MS);

// ── The Sandcomb harvester ───────────────────────────────────────────────────
// One machine works the spice fields for everyone to see, ride on and fight over.
let harvester = null;
let harvesterNoiseAt = 0;

function tickHarvester(dt) {
  if (!harvester) {
    // HARVESTER_AT="x,z,heading" starts it somewhere chosen, for tests.
    const at = String(process.env.HARVESTER_AT || "").split(",").map(Number);
    harvester = at.length === 3 && at.every(Number.isFinite)
      ? Harvester.create(at[0], at[1], at[2]) : Harvester.start(spiceNodes, surfaceAt);
  }
  const { cleared, noise } = Harvester.step(harvester, dt, spiceNodes, surfaceAt);
  if (cleared !== null) {
    const node = spiceNodes.find(n => n.id === cleared);
    if (node) {
      node.active = false;
      node.remaining = 0;
      node.decayTimer = -1;
      node.respawnTimer = SPICE_RESPAWN_SECONDS;
      io.emit("nodeHarvested", node.id);
      io.emit("spiceNodeSync", node);
    }
  }
  // Drums and comb are loud. The worm only hears it when someone is near enough to matter.
  harvesterNoiseAt -= dt;
  if (noise > 0 && harvesterNoiseAt <= 0) {
    harvesterNoiseAt = 1;
    pushNoiseHotspot("harvester", harvester.x, harvester.z, noise, { ttl: 1.6, signLevel: noise, radius: 420 });
  }
  io.emit("harvester", Harvester.view(harvester));
}

setInterval(() => {
  for (const p of players.values()) {
    if (p.thumperActive && Date.now() >= p.thumperUntil) { p.thumperActive = false; p.thumperSignal = 0; }
  }
  tickRace();
  tickHarvester(WORM_TICK_MS / 1000);
  tickWorm(WORM_TICK_MS / 1000);
  io.emit("wormSync", {
    position: { x: worm.position.x, z: worm.position.z },
    velocity: { x: worm.velocity.x, z: worm.velocity.z },
    state: worm.state,
    phase: worm.phase,
    timer: worm.timer,
    cooldown: worm.cooldown,
    noisePressure: worm.noisePressure,
    target: { x: worm.target.x, z: worm.target.z },
    targetHotspot: worm.targetHotspot ? { ...worm.targetHotspot } : null,
    breach: worm.breach || null,
    riderId: worm.riderId || null,
    rideSeat: worm.riderId ? worm.rideSeat : 0,
    rideLeft: worm.riderId ? Math.max(0, WORM_CFG.rideMaxSeconds - worm.rideTime) : 0,
    worldTime: getWorldTimeSeconds(),
  });
}, WORM_TICK_MS);

// ── Poison tick ──────────────────────────────────────────────────────────────

const POISON_TICK_MS = 200;
setInterval(() => {
  const dt = POISON_TICK_MS / 1000;
  for (const p of players.values()) {
    if (p.poisonTimer <= 0) continue;
    p.poisonTimer = Math.max(0, p.poisonTimer - dt);
    if (p.health <= 0) { p.poisonTimer = 0; continue; }
    if (isSpawnProtected(p)) continue;
    const dmg = POISON_DPS * dt;
    p.health = Math.max(0, p.health - dmg);
    io.emit("playerDamaged", { id: p.id, health: p.health, attackerId: p.poisonAttackerId, attackType: "poison" });
	    if (p.health <= 0) {
	      vehicles.release(p, { home: true });
			      dropPlayerCarriedSpice(p);
	      clearPlayerTransientState(p, { clearCarry: true });
	      emitPlayerCarry(p);
	      io.emit("playerKilled", { id: p.id, killerId: p.poisonAttackerId });
      emitDeathEvent(p.id, p.poisonAttackerId, "poison");
      schedulePlayerRespawn(p.id, 3000);
    }
  }
}, POISON_TICK_MS);

// ── Coriolis storm ───────────────────────────────────────────────────────────
// Storms never start by themselves. Someone holding the server's STORM_ADMIN_KEY calls one;
// without that setting there are no storms online. Clients work the storm out from the record
// sent here, so only its start and end are announced.

const STORM_ADMIN_KEY = process.env.STORM_ADMIN_KEY || "";
const STORM_TICK_MS = 250;
let storm = null, stormStartedAt = 0, stormCount = 0;
const stormSample = {};
function stormState() {
  return storm ? { storm, age: (Date.now() - stormStartedAt) / 1000 } : null;
}
function setStorm(next, age = 0) {
  storm = next;
  stormStartedAt = Date.now() - age * 1000;
  io.emit("storm", stormState());
  console.log(next ? `[storm] called (age ${age.toFixed(0)} s)` : "[storm] cleared");
}
function stormControl(player, action) {
  if (action === "clear") return setStorm(null);
  // "peak" puts the middle of the storm over the caller at once.
  const next = action === "peak" ? Storm.cellOver(player.x, player.z, { id: ++stormCount }) : Storm.cell({ id: ++stormCount });
  setStorm(next, action === "peak" ? Storm.ageAtPeak(next, player.x, player.z) : 0);
}
setInterval(() => {
  if (!storm) return;
  const age = (Date.now() - stormStartedAt) / 1000;
  if (age > Storm.lifetime(storm)) return setStorm(null);
  for (const p of players.values()) {
    // A craft's hull keeps its pilot safe; the wind is the pilot's problem, not the sand.
    if (p.health <= 0 || p.vehicle || isSpawnProtected(p)) continue;
    const { intensity } = Storm.sample(storm, p.x, p.y, p.z, age, stormSample);
    const rate = Storm.damageRate(intensity);
    if (rate <= 0 || Storm.sheltered(storm, World, terrain, p.x, p.y, p.z)) continue;
    p.health = Math.max(0, p.health - rate * STORM_TICK_MS / 1000);
    io.emit("playerDamaged", { id: p.id, health: p.health, attackerId: p.id, attackType: "storm" });
    if (p.health <= 0) {
      dropPlayerCarriedSpice(p);
      clearPlayerTransientState(p, { clearCarry: true });
      emitPlayerCarry(p);
      io.emit("playerKilled", { id: p.id, killerId: p.id });
      emitDeathEvent(p.id, p.id, "storm");
      schedulePlayerRespawn(p.id, 3000);
    }
  }
}, STORM_TICK_MS);

// ── Socket.io ─────────────────────────────────────────────────────────────────

// Report the revision of the running process, even if the release symlink moves.
const fs = require("node:fs");
const revisionFile = require("node:path").join(__dirname, "REVISION");
const revision = fs.existsSync(revisionFile) ? fs.readFileSync(revisionFile, "utf8").trim() : "development";
if (!/^(development|[a-f0-9]{40})$/.test(revision)) throw new Error("Invalid release revision");

// The page asks for the map seed before it builds anything, so it builds the right desert first time.
const serveFiles = staticFiles(__dirname);
const httpServer = createServer((req, res) => {
  if (req.url.split("?")[0] !== "/seed.js") return serveFiles(req, res);
  res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store", "X-Spice-Revision": revision });
  res.end(`window.SPICE_SERVER_SEED = ${MAP_SEED};`);
});

const io = new Server(httpServer, {
  maxHttpBufferSize: 8192,
  // Prefer WebSocket, fall back to polling
  transports: ["websocket", "polling"],
});

const patrol = Patrol.create({
  ground: (x, z) => World.groundHeight(terrain, x, z),
  obstacle: (p, d, length) => City.hit(terrain.city, p, d, length),
  shoot: data => io.emit("raptorFired", data),
  damage: (craft, amount) => vehicles.damage(craft, amount, "patrol", "patrol"),
});
const vehicles = createVehicles({
  patrol: patrol.wing,
  getPlayer: id => players.get(id),
  onReaction: finishReaction,
  terrain, broadcast: (event, data) => io.emit(event, data),
  onLoaded: emitPlayerCarry,
  onSpill: spawnSpiceDrop,
  onDelivery(player, amount, plume) {
    if (!race || race.phase === "results" || getWorldTimeSeconds() >= race.endsAt) return false;
    const bonus = Race.deposit(race, scores, { name: player.name, team: player.team, spiceCarry: amount, plumeCarry: plume });
    io.emit("raceSync", race);
    io.emit("scoreUpdate", scores);
    io.to(player.id).emit("thopterDelivered", { amount, bonus });
    return true;
  },
  onPassengerExit(p) {
    p.surfaceType = surfaceAt(p.x, p.z);
    io.to(p.id).emit("raptorExited", { x: p.x, y: p.y, z: p.z });
    io.emit("playerMoved", movedPayload(p));
  },
  onDestroyed(event) {
    killRaptorPilot(event);
    for (const pilotId of event.passengerIds) killRaptorPilot({ ...event, pilotId });
  },
});

// The craft's guns and thumper (raptor-weapons.js).
const raptorWeapons = createRaptorWeapons({
  terrain, vehicles, surfaceAt, players, broadcast: (event, data) => io.emit(event, data),
  hurt: applyPlayerDamage, detonate: detonateShield,
});
let patrolTick = 0;
setInterval(() => {
  vehicles.stepShields(1 / 30);
  vehicles.stepFire(1 / 30);
  raptorWeapons.tick(1 / 30);
  if (!players.size || !race || race.phase === "results") {
    if (patrol.phase !== "idle") io.emit("patrolState", null);
    patrol.clear();
    return;
  }
  const before = patrol.phase;
  patrol.step(1 / 30, vehicles.crafts.filter(c => c.team === "fremen"));
  if (before !== patrol.phase || (patrol.phase !== "idle" && ++patrolTick % 3 === 0)) {
    io.emit("patrolState", patrol.snapshot());
  }
}, 1000 / 30);

// A thumper dropped from the air starts working when it lands, for the pilot who dropped it.
function landThumper(playerId, dropId, fall, round) {
  const p = players.get(playerId);
  if (round !== race?.number) return;
  const works = !fall.broken && Boolean(p) && p.health > 0;
  if (works) {
    Object.assign(p, { thumperActive: true, thumperX: fall.to.x, thumperZ: fall.to.z, thumperSignal: 1 });
    p.thumperUntil = Date.now() + Tuning.raptorThumperSeconds * 1000;
    p.thumperLandedAt = Date.now(); // their page needs a moment to start reporting it
  } else if (p) p.thumperUntil = 0;
  io.emit("raptorThumperLanded", { id: playerId, drop: dropId, x: fall.to.x, y: fall.to.y, z: fall.to.z, broken: !works });
}
let thumperDrops = 0;

// A destroyed craft takes its pilot with it.
function killRaptorPilot({ pilotId, attackerId, cause }) {
  const pilot = players.get(pilotId);
  if (!pilot) return;
  Object.assign(pilot, { vehicle: null, vehicleMode: null, flying: false });
  if (pilot.health <= 0) return; // the worm has them already
  pilot.health = 0;
  const killerId = players.has(attackerId) ? attackerId : pilotId;
  dropPlayerCarriedSpice(pilot);
  clearPlayerTransientState(pilot, { clearCarry: true });
  emitPlayerCarry(pilot);
  io.emit("playerDamaged", { id: pilotId, health: 0, attackerId: killerId, attackType: cause });
  io.emit("playerKilled", { id: pilotId, killerId });
  emitDeathEvent(pilotId, killerId, cause === "patrol" || cause === "ram" || cause === "atomic_holtzman" ? cause : killerId === pilotId ? "crash" : cause);
  schedulePlayerRespawn(pilotId, 3000);
}

function isShieldBlockedAttack(attackType) {
  return attackType === "maula" || ["raptorGuns", "mine", "missile", "cannon", "rifle", "lance", "hammer"].includes(attackType);
}

function applyPlayerDamage(targetId, damage, attackerId, attackType = "generic", extra = null) {
  const target = players.get(targetId);
  if (!target || target.health <= 0) return false;
  if (isSpawnProtected(target) && !(attackType === "atomic_holtzman" && targetId === attackerId)) return false;
  if (target.shieldActive && isShieldBlockedAttack(attackType)) {
    io.to(attackerId).emit("shieldBlocked", { targetId, attackType });
    return false;
  }
  const clampedDamage = Math.max(0, Math.min(Number(damage) || 0, target.health));
  target.health = Math.max(0, target.health - clampedDamage);
  target.lastDamagedAt = Date.now();
  io.emit("playerDamaged", {
    id: targetId,
    health: target.health,
    attackerId,
    attackType,
    damage: clampedDamage,
    ...(extra || {}),
  });
  if (target.health <= 0) {
    vehicles.release(target, { home: true });
    dropPlayerCarriedSpice(target);
    clearPlayerTransientState(target, { clearCarry: true });
    emitPlayerCarry(target);
    io.emit("playerKilled", { id: targetId, killerId: attackerId, attackType });
    emitDeathEvent(targetId, attackerId, attackType);
    schedulePlayerRespawn(targetId, 3000);
  }
  return true;
}

function detonateShield(shieldTarget, attackerId) {
  vehicles.react({ x: shieldTarget.x, y: shieldTarget.y + (shieldTarget.crouching ? 1.9 : 2.78), z: shieldTarget.z }, attackerId);
}

function finishReaction(result, attackerId) {
  for (const point of result.points) atomicHotspot(point);
  for (const p of players.values()) {
    if (p.health <= 0 || p.vehicle) continue;
    const damage = Kit.reactionDamage(p, result.points);
    if (damage > 0) applyPlayerDamage(p.id, damage, attackerId, "atomic_holtzman");
  }
  io.emit("holtzmanDetonation", { ...result, from: attackerId });
}

function atomicHotspot({ x, z }) {
  const wormEligible = surfaceAt(x, z) === "sand";
  // Server-side atomic hotspot fallback so worm reaction does not depend on
  // client hotspot emit timing/connectivity.
  if (wormEligible) {
    pushNoiseHotspot("atomic_holtzman", x, z, 1.0, {
      radius: 540,
      ttl: 30,
      signLevel: 1.0,
    });
    if (worm.phase === "idle" && worm.state === "off_map") {
      worm.cooldown = 0;
      worm.noisePressure = Math.max(worm.noisePressure, WORM_CFG.noisePressureSpawnThreshold);
      spawnWormOutsideCluster({ x, z, source: "atomic_holtzman" }, getWorldTimeSeconds());
    } else if (
      worm.phase === "idle"
      && (worm.state === "inbound" || worm.state === "hunting")
      && worm.targetSource !== "atomic_holtzman"
    ) {
      trackWormTargetHotspot({ x, z, source: "atomic_holtzman" }, WORM_TICK_MS / 1000);
    }
  }

}

io.on("connection", (socket) => {
  const clientSeed = parseMapSeed(socket.handshake.auth?.seed);
  if (clientSeed !== null && clientSeed !== MAP_SEED) {
    socket.emit("seedMismatch", { seed: MAP_SEED });
    socket.disconnect(true);
    return;
  }

  // Replace this session's previous socket first, so a reconnecting player never counts twice.
  const sessionToken = sanitizePlayerToken(typeof socket.handshake.auth?.playerToken === "string" ? socket.handshake.auth.playerToken : "");
  const session = sessionToken ? (playerSessions.get(sessionToken) || null) : null;
  if (session?.socketId && session.socketId !== socket.id) {
    const prevSocket = io.sockets.sockets.get(session.socketId);
    if (prevSocket) {
      prevSocket.emit("sessionReplaced");
      prevSocket.disconnect(true);
    }
  }

  if (players.size >= MAX_PLAYERS) {
    socket.emit("serverFull");
    socket.disconnect(true);
    return;
  }

  // A quick reconnect (network blip, reload) resumes where the player left off.
  const saved = session?.saved && Date.now() < session.saved.until ? session.saved : null;
  if (session) session.saved = null;
  const team = session?.team || assignTeam();
  const spawn = saved ? { x: saved.x, z: saved.z } : pickPlayerSpawnPoint(socket.id, team);
  const rawName = sanitizePlayerName(socket.handshake.auth?.name);
  const name = rawName || session?.name || fallbackPlayerName(socket.id, sessionToken);
  const player = {
    id: socket.id,
    name,
    team,
    x: spawn.x, y: World.groundHeight(terrain, spawn.x, spawn.z), z: spawn.z,
    rotY: 0,
    spiceCarry: saved ? saved.spiceCarry : 0,
    plumeCarry: saved?.plumeCarry || 0,
    health: saved ? saved.health : 100,
    equipped: "knife",
    surfaceType: surfaceAt(spawn.x, spawn.z),
    noiseLevel: 0,
    signLevel: 0,
    shieldActive: false,
    poisonTimer: 0,
    poisonAttackerId: null,
    harvestActive: false,
    thumperActive: false,
    thumperX: 0,
    thumperZ: 0,
    thumperSignal: 0,
    spawnProtectedUntil: saved ? 0 : getWorldTimeSeconds() + SPAWN_PROTECTION_SECONDS,
    vx: 0,
    vz: 0,
    moveTime: 0,
  };
  Rules.reset(player);
  if (saved) {
    player.darts = saved.darts;
    player.rifleAmmo = saved.rifleAmmo;
    player.rockets = saved.rockets;
    player.nextRocketAt = saved.nextRocketAt;
  }
  if (!race) race = Race.start(getWorldTimeSeconds());
  players.set(socket.id, player);
  // Drop malformed and excessive events before any handler dereferences input.
  const objectEvents = new Set(["stormControl", "move", "wormSteer", "noiseHotspot", "harvestNode", "beginHarvest", "hitPlayer", "weaponFired", "rifleFire", "rocketFire", "equipWeapon", "boardRaptor", "hitRaptor", "raptorCrash", "raptorFire", "raptorHit", "thopterFit", "thopterFire", "raptorThumper", "fallDamage"]);
  const limits = new Map();
  socket.use(([event, data], next) => {
    if (objectEvents.has(event) && !Rules.record(data)) return;
    if (![...objectEvents, "spiceDeposited", "pickupSpiceDrop", "cancelHarvest", "wormMount", "wormDismount", "exitRaptor", "vehicleShield", "stormControl"].includes(event)) return;
    const now = Date.now();
    let limit = limits.get(event);
    if (!limit || now - limit.at >= 1000) { limit = { at: now, count: 0 }; limits.set(event, limit); }
    const cap = ["move", "hitPlayer", "hitRaptor", "raptorHit"].includes(event) ? 100 : 15;
    if (++limit.count > cap) return;
    next();
  });
  socket.on("wormMount", () => {
    if (player.health <= 0 || player.vehicle || !isWormMountable() || World.isOnBasePlatform(player.x, player.z)) return;
    if (!isPlayerInMountReach(player)) return;
    beginWormRide(player);
  });
  socket.on("wormSteer", ({ yaw, throttle }) => {
    if (worm.riderId !== socket.id) return;
    if (Rules.finite(yaw)) worm.rideYaw = yaw;
    worm.rideThrottle = [-1, 1, 2].includes(throttle) ? throttle : 0;
  });
  socket.on("wormDismount", () => {
    if (worm.riderId === socket.id && worm.rideTime > 0.6) endWormRide("jump");
  });
  socket.on("equipWeapon", ({ weapon }) => {
    if (player.health > 0 && Rules.WEAPONS.has(weapon)) player.equipped = weapon;
  });
  // ── Raptor Scout: boarding and leaving are decided here, the page only asks ──
  socket.on("boardRaptor", ({ id }) => {
    const refused = worm.riderId === socket.id ? "dead" : vehicles.board(player, id);
    if (refused) socket.emit("raptorRejected", { reason: refused });
    else {
      const passenger = player.vehicle === "passenger";
      socket.emit("raptorBoarded", { id, passenger });
      if (passenger) socket.broadcast.emit("playerMoved", movedPayload(player));
    }
  });
  socket.on("exitRaptor", () => {
    const passenger = player.vehicle === "passenger";
    if (!vehicles.exit(player)) socket.emit("raptorExitRejected");
    else if (!passenger) socket.emit("raptorExited");
  });
  socket.on("rifleFire", ({ direction }) => {
    raptorWeapons.fireRifle(player, direction);
    socket.emit("rifleAmmo", player.rifleAmmo);
  });
  socket.on("rocketFire", ({ direction }) => {
    raptorWeapons.fireRocket(player, direction);
    socket.emit("rocketAmmo", { rounds: player.rockets, cooldownMs: Math.max(0, player.nextRocketAt - Date.now()) });
  });
  socket.on("weaponFired", (data) => {
    if (player.vehicle) return; // both hands are on the controls
    if (!Rules.fireDart(player, data)) return;
    socket.broadcast.emit("dartFired", { id: socket.id, darts: player.darts, x: player.x, y: player.y, z: player.z, direction: { x: player.shot.direction.x, y: player.shot.direction.y, z: player.shot.direction.z } });
  });
  socket.on("beginHarvest", ({ id }) => {
    tickRace();
    if (race.phase !== "run") return;
    const node = Number.isInteger(id) ? spiceNodes[id] : null;
    if (player.health <= 0 || player.vehicle || !node?.active || Rules.distance(player, node) > 9) return;
    if (player.harvest?.id === id) return;
    player.harvest = { id, x: player.x, z: player.z, at: Date.now() };
  });
  socket.on("cancelHarvest", () => { player.harvest = null; });
  if (sessionToken) {
    playerSessions.set(sessionToken, {
      name,
      team,
      socketId: socket.id,
      lastSeen: Date.now(),
    });
    socketSessionTokens.set(socket.id, sessionToken);
  }

  console.log(`[+] ${socket.id} "${name}" joined as ${team} (${players.size} players)`);

  // Send new player the full world state
  socket.emit("welcome", { id: socket.id, team, spawn, snapshot: getWorldSnapshot(),
    rockets: player.rockets, rocketCooldownMs: Math.max(0, player.nextRocketAt - Date.now()) });

  // Tell everyone else about the new player
  socket.broadcast.emit("playerJoined", publicPlayer(player));

  // ── Position updates (high frequency) ──
  socket.on("move", (data) => {
    const p = players.get(socket.id);
    if (!p || p.health <= 0 || p.vehicle === "passenger") return;
    if (worm.riderId === socket.id) return; // the worm carries its rider; their own moves wait
    // The client can send one last walking position while the boarding
    // acknowledgement is in flight. It must never move the hull to the pilot.
    if (p.vehicle && !Rules.RAPTOR_MODES.has(data?.vehicleMode)) return;
    // Someone on the harvester's deck is carried along with it.
    const riding = harvester && Number.isFinite(data?.x) && Harvester.aboard(harvester, data.x, data.z, 6);
    const pullSpeed = (["warning", "breach"].includes(worm.phase) && Rules.distance(p, worm.target) < WORM_CFG.pullRadius ? 22 : 0)
      + (riding ? Harvester.SPEED + 2 : 0);
    if (!Rules.move(p, data, terrain, Date.now(), pullSpeed, vehicles.crafts)) {
      if (!p.lastCorrectionAt || Date.now() - p.lastCorrectionAt > 200) {
        p.lastCorrectionAt = Date.now();
        socket.emit("positionCorrection", { x: p.x, y: p.y, z: p.z });
      }
      return;
    }
    const x = Number(data.x) || 0;
    const z = Number(data.z) || 0;
    const nowSec = getWorldTimeSeconds();
    const dt = p.moveTime > 0 ? Math.min(0.25, Math.max(0.016, nowSec - p.moveTime)) : 0;
    if (dt > 0) {
      p.vx = (x - p.x) / dt;
      p.vz = (z - p.z) / dt;
    } else {
      p.vx = 0;
      p.vz = 0;
    }
    p.moveTime = nowSec;
	    p.x = x;
	    p.y = data.y;
	    p.z = z;
	    p.rotY = data.rotY;
	    p.equipped = data.equipped;
    // A glider overhead is out of the sand, as someone in a craft is.
    // The harvester's deck is off the sand, like standing on a craft.
    const onDeck = riding && data.y > World.groundHeight(terrain, x, z) + 4;
    p.surfaceType = vehicles.onMove(p, data) || p.gliding ? "air" : p.raptorSupport || onDeck ? "rock" : surfaceAt(x, z);
    // The pilot's movement is sufficient to render everyone in the cabin.
    // Passengers send no moves, but still need the same fuel snapshots as the pilot.
    if (p.vehicle === "raptor" && nowSec >= (p.syncFuelAt || 0)) {
      const craft = vehicles.craftOf(p);
      sendStores(craft);
      for (const rider of craft.passengers) io.to(rider.id).emit("thopterStores", { id: craft.id, ...vehicles.stores(craft) });
      p.syncFuelAt = nowSec + 1;
    }
    p.shieldActive = Rules.shield(p, Boolean(data.shieldActive) && !p.vehicle);
    p.harvestActive = Boolean(p.harvest);
    p.climbing = Boolean(data.climbing);
    p.crouching = data.crouching === true && !p.climbing && !p.vehicle && worm.riderId !== p.id;
    p.holstered = Boolean(data.holstered);
    // For drawing the arms on other screens only; hits are judged from position and facing.
    p.aimPitch = Rules.finite(data.aimPitch) ? clamp(data.aimPitch, -1.6, 1.6) : 0;
    p.aimYaw = Rules.finite(data.aimYaw) ? clamp(data.aimYaw, -Math.PI, Math.PI) : data.rotY;
    p.swing = Number.isInteger(data.swing) ? data.swing & 255 : 0;
    // Client values can only raise the server's own estimate, never hide a player from the worm.
    const floor = Rules.noiseFloor(p, dt || 0.05);
    p.noiseLevel = Math.max(floor.noise, Rules.finite(data.noiseLevel) ? clamp(data.noiseLevel, 0, 1) : 0);
    p.signLevel = Math.max(floor.sign, Rules.finite(data.signLevel) ? clamp(data.signLevel, 0, 1) : 0);
    const justLanded = Date.now() - (p.thumperLandedAt || 0) < 1500;
    if ((!data.thumperActive && !justLanded) || Date.now() > p.thumperUntil) {
      p.thumperActive = false;
      p.thumperSignal = 0;
    }
    const beam = data.beamEnd;
    p.beamEnd = p.equipped === "lasgun" && Rules.record(beam) && ["x", "y", "z"].every(k => Rules.finite(beam[k]))
      && Rules.distance(p, beam) <= 520 ? { x: beam.x, y: beam.y, z: beam.z } : null;
    // Relay to everyone else — don't echo back to sender
    socket.broadcast.emit("playerMoved", movedPayload(p));
  });

  // A hard landing. The client reports its impact speed; the damage is worked out here.
  // Calling or clearing a storm needs the server's admin key.
  socket.on("stormControl", (data) => {
    const p = players.get(socket.id);
    const key = Buffer.from(typeof data?.key === "string" ? data.key : ""), wanted = Buffer.from(STORM_ADMIN_KEY);
    if (!p || !wanted.length || key.length !== wanted.length || !crypto.timingSafeEqual(key, wanted)) {
      socket.emit("stormRefused");
      return;
    }
    if (["call", "peak", "clear"].includes(data.action)) stormControl(p, data.action);
  });

  socket.on("fallDamage", (data) => {
    const p = players.get(socket.id);
    if (!p || p.health <= 0 || p.vehicle || worm.riderId === socket.id) return;
    const now = Date.now();
    if (now - (p.lastFallAt || 0) < 800) return;
    p.lastFallAt = now;
    const damage = Rules.fallDamage(Number(data?.speed), p.surfaceType === "sand");
    if (damage > 0) applyPlayerDamage(socket.id, damage, socket.id, "fall");
  });

  socket.on("noiseHotspot", (data) => {
    if (!data) return;
    const p = players.get(socket.id);
    const kind = typeof data.kind === "string" ? data.kind : "generic";
    if (!p || p.health <= 0 || kind !== "thumper") return;
    if (p.vehicle && !p.thumperActive) return; // from a craft they are dropped, not planted
    const x = data.x;
    const z = data.z;
    const strength = Rules.finite(data.strength) ? clamp(data.strength, 0, 1) : 0;
    if (!Number.isFinite(x) || !Number.isFinite(z) || !isInsideWorldBounds(x,z)) return;
    if (kind !== "thumper" && Math.hypot(p.x-x,p.z-z) > 15) return;
    if (kind === "thumper") {
      const existing = p.thumperActive && Date.now() < p.thumperUntil;
      if (existing && Math.hypot(p.thumperX-x,p.thumperZ-z) > 1) return;
      if (!existing) {
        if (Date.now() < p.thumperUntil || Math.hypot(p.x-x,p.z-z) > 15 || surfaceAt(x, z) === "rock") return;
        p.thumperUntil = Date.now() + 24000;
      }

      p.thumperActive = true;
      p.thumperX = Number.isFinite(x) ? x : p.x;
      p.thumperZ = Number.isFinite(z) ? z : p.z;
      p.thumperSignal = Math.max(p.thumperSignal || 0, strength);
    }
    pushNoiseHotspot(
      kind,
      x,
      z,
      strength,
      {
        radius: kind === "thumper" ? 240 : 120,
        ttl: kind === "thumper" ? 2 : 4,
        signLevel: strength,
      }
    );
    if (kind === "thumper" && Number.isFinite(x) && Number.isFinite(z)) {
      const thumperTarget = {
        x,
        z,
        source: "thumper",
        ownerId: socket.id,
      };
      if (worm.phase === "idle" && worm.state === "off_map" && worm.cooldown <= 0) {
        worm.noisePressure = Math.max(worm.noisePressure, WORM_CFG.noisePressureSpawnThreshold);
        spawnWormOutsideCluster(thumperTarget, getWorldTimeSeconds());
      } else if (worm.phase === "idle" && (worm.state === "inbound" || worm.state === "hunting")) {
        trackWormTargetHotspot(thumperTarget, WORM_TICK_MS / 1000);
      }
    }
  });

  // ── Spice harvested ──
	  socket.on("harvestNode", (data) => {
      tickRace();
	    const p = players.get(socket.id);
	    if (!p || p.health <= 0) return;
	    const nodeId = data.id;
	    const node = Number.isInteger(nodeId) ? spiceNodes[nodeId] : null;
	    const harvest = p.harvest;
    p.harvest = null;
    if (race.phase !== "run" || !node || !node.active || !harvest || harvest.id !== nodeId || Date.now() - harvest.at < 4350
        || Rules.distance(p, node) > 9 || Rules.distance(p, harvest) > 1.2) {
      if (node) socket.emit("spiceNodeSync", node);
	      emitPlayerCarry(p, socket);
	      return;
	    }

	    const carry = getPlayerSpiceCarry(p);
	    const bagSpace = Math.max(0, SPICE_MAX_CARRY - carry);
	    const takenAmount = Math.min(
	      node.remaining,
	      bagSpace
	    );
	    if (takenAmount <= 0) {
	      emitPlayerCarry(p, socket);
	      io.emit("spiceNodeSync", node);
	      return;
	    }

	    setPlayerSpiceCarry(p, carry + takenAmount);
      if (node.reserved) p.plumeCarry += takenAmount;
	    node.remaining = Math.max(0, node.remaining - takenAmount);

	    if (node.remaining <= 0) {
	      node.active = false;
      node.decayTimer = -1;
      node.respawnTimer = SPICE_RESPAWN_SECONDS;
      io.emit("nodeHarvested", nodeId);
    } else {
      node.active = true;
      node.respawnTimer = 0;
      // Start decay timer on first partial harvest
      if (node.decayTimer < 0) {
        node.decayTimer = SPICE_DECAY_SECONDS;
      }
	    }
	    io.emit("spiceNodeSync", node);
	    emitPlayerCarry(p);
	  });

	  // ── Spice deposited ──
	  socket.on("spiceDeposited", () => {
      tickRace();
	    const p = players.get(socket.id);
	    if (!p || p.health <= 0) return;
	    if (p.vehicle || race.phase === "results" || !isPlayerNearSpiceDepot(p)) {
	      emitPlayerCarry(p, socket);
	      socket.emit("spiceDepositRejected", {
	        reason: race.phase === "results" ? "round_over" : "not_at_depot",
	        spiceCarry: getPlayerSpiceCarry(p),
	      });
	      return;
	    }
	    const depositedAmount = getPlayerSpiceCarry(p);
	    if (depositedAmount <= 0) {
	      emitPlayerCarry(p, socket);
	      socket.emit("spiceDepositRejected", {
	        reason: "no_spice",
	        spiceCarry: getPlayerSpiceCarry(p),
	      });
	      return;
	    }
	    const bonus = Race.deposit(race, scores, p);
      io.emit("raceSync", race);
	    setPlayerSpiceCarry(p, 0);
	    p.health = 100;
    p.poisonTimer = 0;
    p.darts = Tuning.maulaMaxDarts;
    p.rifleAmmo = Tuning.rifleCapacity;
    p.rockets = Kit.launcher(p.team).capacity;
    io.emit("playerPoisoned", { id: p.id, duration: 0 });
	    io.emit("scoreUpdate", scores);
	    emitPlayerCarry(p);
	    socket.emit("spiceDepositAccepted", {
	      amount: depositedAmount,
        bonus,
	      spiceCarry: getPlayerSpiceCarry(p),
	      scores,
	      health: p.health,
	    });
	    io.emit("playerDamaged", { id: socket.id, health: p.health, attackerId: "bank" });
	  });

  // ── Spice drop pickup ──
  socket.on("pickupSpiceDrop", (dropId) => {
      tickRace();
      if (race.phase !== "run") return;
	    const p = players.get(socket.id);
	    if (!p || p.health <= 0 || p.vehicle) return;
	    const drop = spiceDrops.get(dropId);
	    if (!drop || Rules.distance(p, drop) > 5) return;
	    const take = Math.min(drop.amount, SPICE_MAX_CARRY - getPlayerSpiceCarry(p));
	    if (take <= 0) return;
	    setPlayerSpiceCarry(p, getPlayerSpiceCarry(p) + take);
	    const plumeTaken = Math.min(take, drop.plumeCarry);
      p.plumeCarry += plumeTaken;
      drop.plumeCarry -= plumeTaken;
      drop.amount -= take;
	    if (drop.amount <= 0) {
	      spiceDrops.delete(dropId);
	    }
	    io.emit("spiceDropPickedUp", {
	      dropId,
	      playerId: socket.id,
	      taken: take,
	      remaining: drop.amount || 0,
	      spiceCarry: getPlayerSpiceCarry(p),
	    });
		    emitPlayerCarry(p);
		  });

  // Local NPCs have no authoritative health/death state and cannot mint shared spice.
  // Maula poison is applied only alongside a validated, server-tracked projectile hit.
  function handleHit({ targetId, attackType }) {
    const attacker = players.get(socket.id);
    const target = players.get(targetId);
    if (attacker?.vehicle) return;
    const wasShielded = Boolean(target && !target.vehicle && target.shieldActive);
    const damage = Rules.hit(attacker, target, attackType, terrain);
    if (!damage) return;
    if (target.vehicle) { // the hull takes it, not the pilot
      vehicles.damage(vehicles.craftOf(target) || vehicles.passengerCraft(target), damage, socket.id, attackType);
      return;
    }
    if (attackType === "lasgun" && target.shieldActive) {
      detonateShield(target, socket.id);
      return;
    }
    const shieldPierced = attackType === "knife" && wasShielded;
    const extra = shieldPierced
      ? { shieldPierced: true, shieldActive: Boolean(target.shieldActive), shieldCharge: target.shieldCharge }
      : null;
    if (!applyPlayerDamage(targetId, damage, socket.id, attackType, extra)) return;
    if (shieldPierced && !target.shieldActive && target.health > 0) {
      io.emit("playerMoved", movedPayload(target));
    }
    if (attackType === "maula" && target.health > 0 && !target.shieldActive) {
      target.poisonTimer = POISON_DURATION;
      target.poisonAttackerId = socket.id;
      io.emit("playerPoisoned", { id: targetId, duration: POISON_DURATION });
    }
  }
  socket.on("hitPlayer", handleHit);

  // ── Raptor Scout damage ──
  socket.on("hitRaptor", ({ id, attackType } = {}) => {
    const craft = vehicles.combatants.find(c => c.id === id);
    const damage = vehicles.strike(players.get(socket.id), craft, attackType);
    if (damage > 0) vehicles.damage(craft, damage, socket.id, attackType);
  });
  socket.on("raptorCrash", (data) => {
    const p = players.get(socket.id);
    const craft = vehicles.craftOf(p);
    const now = Date.now();
    if (!craft || now - (p.lastCrashAt || 0) < 500) return;
    p.lastCrashAt = now;
    vehicles.damage(craft, Rules.crashDamage(Number(data?.speed)), socket.id, "crash");
  });

  // Only the server dispenses ammunition and fuel or changes equipment.
  function sendStores(craft) {
    if (craft?.armed) socket.emit("thopterStores", { id: craft.id, ...vehicles.stores(craft) });
  }
  socket.on("vehicleShield", () => {
    if (!vehicles.toggleShield(player)) socket.emit("raptorState", vehicles.state());
  });
  socket.on("thopterFit", ({ weapon, thumper }) => {
    if (typeof weapon === "string" || typeof thumper === "boolean") vehicles.refit(player, weapon, thumper);
    sendStores(vehicles.craftOf(player));
  });
  socket.on("thopterFire", ({ direction }) => {
    raptorWeapons.special(player, direction);
    sendStores(vehicles.craftOf(player));
  });
  socket.on("raptorFire", (data) => {
    const p = players.get(socket.id);
    const shot = raptorWeapons.fire(p, data);
    sendStores(vehicles.craftOf(p));
    if (!shot) return;
    socket.broadcast.emit("raptorFired", { id: socket.id, x: shot.x, y: shot.y, z: shot.z, direction: shot.direction });
    raptorWeapons.noise(p, shot, noiseHotspots, pushNoiseHotspot);
  });
  socket.on("raptorHit", ({ shot, craftId, targetId }) => {
    const p = players.get(socket.id);
    if (!p || p.health <= 0) return;
    if (craftId) {
      const craft = vehicles.combatants.find(c => c.id === craftId);
      vehicles.damage(craft, raptorWeapons.hitCraft(p, craft, shot), socket.id, "raptorGuns");
      return;
    }
    const damage = raptorWeapons.hitPlayer(p, players.get(targetId), shot);
    if (damage > 0) applyPlayerDamage(targetId, damage, socket.id, "raptorGuns");
  });
  socket.on("raptorThumper", (mark) => {
    const p = players.get(socket.id);
    const fall = raptorWeapons.drop(p, mark);
    if (fall.refused) { socket.emit("raptorThumperRefused", { reason: fall.refused }); return; }
    const drop = ++thumperDrops, round = race?.number;
    p.thumperUntil = Date.now() + fall.seconds * 1000 + 500; // one at a time
    io.emit("raptorThumperDropped", { id: socket.id, drop, from: fall.from, to: fall.to, vy: fall.vy, seconds: fall.seconds });
    setTimeout(() => landThumper(socket.id, drop, fall, round), fall.seconds * 1000).unref();
  });

  // ── Disconnect ──
  socket.on("disconnect", (reason) => {
    if (worm.riderId === socket.id) endWormRide("lost");
    const sessionTokenOnDisconnect = socketSessionTokens.get(socket.id);
    socketSessionTokens.delete(socket.id);
    const leftPlayer = players.get(socket.id);
    vehicles.release(leftPlayer, { home: true });
    if (sessionTokenOnDisconnect) {
      const sessionState = playerSessions.get(sessionTokenOnDisconnect);
      if (sessionState && sessionState.socketId === socket.id) {
        sessionState.socketId = null;
        sessionState.lastSeen = Date.now();
        if (leftPlayer?.name) sessionState.name = leftPlayer.name;
        if (leftPlayer?.team) sessionState.team = leftPlayer.team;
        const fled = leftPlayer && leftPlayer.health > 0 && isPlayerInDanger(leftPlayer);
        if (fled) dropPlayerCarriedSpice(leftPlayer);
        sessionState.saved = leftPlayer && leftPlayer.health > 0 && !fled ? {
          x: leftPlayer.x,
          z: leftPlayer.z,
          health: leftPlayer.health,
          spiceCarry: getPlayerSpiceCarry(leftPlayer),
          plumeCarry: leftPlayer.plumeCarry,
          darts: leftPlayer.darts,
          rifleAmmo: leftPlayer.rifleAmmo,
          rockets: leftPlayer.rockets,
          nextRocketAt: leftPlayer.nextRocketAt,
          until: Date.now() + SESSION_RESTORE_MS,
        } : null;
      }
    }
    players.delete(socket.id);
    io.emit("playerLeft", socket.id);
    console.log(`[-] ${socket.id} left (${players.size} players) reason=${reason || "unknown"}`);
  });
});

httpServer.listen(PORT, HOST, () => {
  console.log(
    `Spice Jam server listening on :${httpServer.address().port} (seed=${MAP_SEED.toString(16).toUpperCase().padStart(6, "0")})`
  );
});
