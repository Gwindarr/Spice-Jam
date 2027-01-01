const { spiceMaxCarry } = require("../shared/tuning");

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

function carryAmount(value) {
  return Math.max(0, Math.min(spiceMaxCarry, Math.floor(Number(value) || 0)));
}

function getPlayerSpiceCarry(player) {
  if (!player) return 0;
  return carryAmount(player.spiceCarry);
}

function setPlayerSpiceCarry(player, amount) {
  if (!player) return 0;
  player.spiceCarry = carryAmount(amount);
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
    boatId: player.boatId || null,
    swimming: !!player.swimming,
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
    cloakMs: player.cloakUntil ? Math.max(0, player.cloakUntil - Date.now()) : 0,
    rollPhase: player.crouching && !player.vehicle ? player.rollPhase || 0 : 0,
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

module.exports = {
  sanitizePlayerToken, fallbackPlayerName, getPlayerSpiceCarry, setPlayerSpiceCarry, publicPlayer, movedPayload,
};
