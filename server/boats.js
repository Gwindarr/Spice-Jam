const { CALADAN, onCaladan } = require('../shared/world');
const { moorings, canBoard, disembark, boatDraft, maxBoatSpeed } = require('../shared/caladan/boats');
const { WEAPONS } = require('./game-rules');
const { movedPayload } = require('./player-state');

function createBoats(chart, broadcast) {
  const docks = moorings(chart);
  const holds = docks.map(b => ({ ...b, occupant: null }));
  const state = () => holds.map(b => ({ ...b }));
  const local = p => ({ x: p.x - CALADAN.x, y: p.y, z: p.z - CALADAN.z });
  const seat = p => holds.find(b => b.occupant === p.id);
  function setPosition(p, point, now) {
    Object.assign(p, { x: point.x + CALADAN.x, y: point.y, z: point.z + CALADAN.z,
      moveTime: 0, vx: 0, vz: 0, lastMoveAt: now, moveBudget: 3, surfaceType: 'water',
      swimming: false, gliding: false, cliffDescent: null, raptorSupport: null, raptorDeparture: null });
  }
  function board(p, id, now = Date.now()) {
    const b = holds.find(b => b.id === id);
    if (!b || b.occupant || p.health <= 0 || p.vehicle || p.boatId || p.gliding ||
        !onCaladan(p.x, p.z) || !canBoard(chart.harbour, local(p), b)) return false;
    b.occupant = p.id;
    p.boatId = id;
    p.rotY = b.yaw + Math.PI;
    setPosition(p, { ...b, y: 2 }, now);
    broadcast('boatState', state());
    return true;
  }
  function release(p, stepOff = false, now = Date.now()) {
    const b = p && seat(p);
    if (!b) return false;
    b.occupant = p.boatId = null;
    if (stepOff) setPosition(p, disembark(chart.ground, b, b.yaw), now);
    broadcast('boatState', state());
    return true;
  }

  // Use the same speed limit and draft as the local helm. Sample the whole
  // crossing so delayed packets cannot carry a launch across a pier.
  function move(p, data, now = Date.now()) {
    const b = seat(p);
    if (!b || !WEAPONS.has(data.equipped) || ![data.x, data.y, data.z, data.rotY].every(Number.isFinite) || data.y < -4 || data.y > 15) return false;
    const { x, z } = local(data);
    if (Math.hypot(x, z) > CALADAN.radius) return false;
    const dt = Math.max(0, (now - p.lastMoveAt) / 1000);
    const budget = Math.min(3 + maxBoatSpeed * .35, p.moveBudget + maxBoatSpeed * dt);
    const dx = x - b.x, dz = z - b.z, distance = Math.hypot(dx, dz);
    if (distance > budget) return false;
    const steps = Math.max(1, Math.ceil(distance / 2));
    for (let i = 1; i <= steps; i++) {
      if (chart.ground(b.x + dx * i / steps, b.z + dz * i / steps, 2) > boatDraft) return false;
    }
    Object.assign(b, { x, z, yaw: data.rotY - Math.PI });
    p.lastMoveAt = now;
    p.moveBudget = budget - distance;
    return true;
  }
  function reset(players) {
    for (const p of players.values()) p.boatId = null;
    holds.forEach((b, i) => Object.assign(b, docks[i], { occupant: null }));
    broadcast('boatState', state());
  }
  function connect(socket, player) {
    socket.on('boatSeat', ({ id }, reply) => {
      if (typeof reply !== 'function') return;
      if (!(id === null ? release(player, true) : board(player, id))) return reply(null);
      const pose = movedPayload(player);
      socket.broadcast.emit('playerMoved', pose);
      reply(pose);
    });
  }
  return { state, board, release, move, reset, connect };
}

module.exports = { createBoats };
