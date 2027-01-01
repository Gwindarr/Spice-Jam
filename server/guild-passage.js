const World = require('../shared/world');
const { buildGeography } = require('../shared/caladan/islands');
const { airfield, passage } = require('../shared/caladan/passage');
const { movedPayload } = require('./player-state');

function buildCaladan() {
  const chart = buildGeography(World);
  return { ground: chart.ground, harbour: chart.harbour, cove: chart.cove, pads: airfield(World, chart) };
}

// Leave the centre aisle clear for the next arrival if a pilot has
// parked on the default spot. Both ships use the same bay, a quarter turn apart.
function freeBerth(point, crafts, pilot) {
  const axis = point.to === 'caladan' ? 'x' : 'z';
  for (const offset of [0, -32, 32]) {
    const berth = { ...point, [axis]: point[axis] + offset };
    if (crafts.every(c => c === pilot || c.down || c.y == null ||
        Math.hypot(berth.x - c.x, berth.y - c.y, berth.z - c.z) > 26)) return berth;
  }
  return null;
}

function travel(p, to, terrain, vehicles, now = Date.now()) {
  if (p.health <= 0 || p.boatId || p.gliding || p.raptorSupport || now < p.nextFoldAt) return null;
  const craft = vehicles.craftOf(p);
  if (p.vehicle && (!craft || craft.down || craft.pad.model !== 'lighter')) return null;
  let arrival = passage(World, terrain.caladan.harbour, p, p.vehicle, craft?.mode);
  if (!arrival || arrival.to !== to) return null;
  if (craft) {
    arrival = freeBerth(arrival, vehicles.crafts, craft);
    if (!arrival) return null;
  }
  const { x, y, z, yaw, mode } = arrival;
  // Change only movement state. The same session, damage, poison, shield,
  // magazine, cooldowns and cargo cross with the player.
  Object.assign(p, { x, y, z, rotY: yaw, vx: 0, vz: 0, moveTime: 0, moveBudget: 3, lastMoveAt: now,
    nextFoldAt: now + 3000, glideFall: null, glideUntil: 0, cliffDescent: null, raptorDeparture: null,
    harvest: null, harvestActive: false, crouching: false, rollPhase: 0, climbing: false,
    surfaceType: mode === 'hover' ? 'air' : 'rock', noiseLevel: 0, signLevel: 0, serverSign: 0,
    swimming: false, beamEnd: null, vehicleMode: mode || null, flying: mode === 'hover' });
  if (craft) {
    Object.assign(craft, { x, y, z, yaw, mode, kick: null });
    vehicles.announce();
  }
  return arrival;
}

function connectGuild(socket, player, terrain, vehicles, boats) {
  socket.on('guildPassage', ({ to }, reply) => {
    if (typeof reply !== 'function') return;
    const arrival = travel(player, to, terrain, vehicles);
    if (!arrival) return reply(null);
    socket.broadcast.emit('playerMoved', movedPayload(player));
    reply({ arrival, raptors: vehicles.state(), boats: boats.state() });
  });
}

module.exports = { buildCaladan, travel, connectGuild };
