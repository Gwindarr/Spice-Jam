// Server side of the Raptor Scout ornithopters: which craft exist, who is aboard each one and
// where it rests. One craft waits on a pad at each team's base. The page only asks; every
// decision about boarding and leaving is made here.
const World = require('./world');
const Rules = require('./game-rules');

const BOARD_RANGE = 19;          // units from the craft a player may board from
const RETURN_AFTER_MS = 90000;   // an abandoned craft goes back to its pad after this long

function createVehicles({ terrain, broadcast, now = Date.now }) {
  const crafts = World.RAPTOR_PADS.map(pad => ({ pad, id: pad.id, occupant: null, mode: 'landed', leftAt: 0 }));
  const toPad = craft => Object.assign(craft, { x: craft.pad.x, y: null, z: craft.pad.z, yaw: craft.pad.yaw, mode: 'landed', leftAt: 0 });
  crafts.forEach(toPad);

  // y is null while a craft sits on its pad: each page seats it on its own copy of the rock.
  const state = () => crafts.map(c => ({ id: c.id, model: c.pad.model || 'raptor', x: c.x, y: c.y, z: c.z, yaw: c.yaw, occupant: c.occupant, mode: c.occupant ? c.mode : 'landed' }));
  const announce = () => broadcast('raptorState', state());
  const craftOf = player => (player ? crafts.find(c => c.occupant === player.id) : null);

  // Returns null on success, otherwise why not: "dead", "spice", "taken" or "far".
  function board(player, id) {
    const craft = crafts.find(c => c.id === id);
    if (!player || !craft || player.health <= 0 || player.vehicle) return 'dead';
    // A scout carries its pilot and nothing else: spice has to cross the sand on foot.
    if ((player.spiceCarry || 0) > 0) return 'spice';
    if (craft.occupant) return 'taken';
    if (Math.hypot(player.x - craft.x, player.z - craft.z) > BOARD_RANGE) return 'far';
    craft.occupant = player.id;
    craft.mode = 'landed';
    craft.leftAt = 0;
    player.vehicle = craft.pad.model === 'lighter' ? 'lighter' : 'raptor';
    player.vehicleMode = 'landed';
    player.flying = false;
    player.harvest = null;
    announce();
    return null;
  }

  // Stepping out needs a landed craft, somewhere the pilot could also be standing on foot
  // (either on the Arrakis surface or on the Guild Heighliner's magnetic docking deck).
  function exit(player) {
    const craft = craftOf(player);
    if (!craft || craft.mode !== 'landed') return false;
    const deckY = World.heighlinerDeckHeight(player.x, player.z);
    const onDeck = deckY > -Infinity && Math.abs(player.y - deckY) <= 6;
    const ground = World.groundHeight(terrain, player.x, player.z);
    if (!onDeck && player.y > ground + Rules.footCeiling(player, player, terrain)) return false;
    release(player);
    return true;
  }

  // Takes the pilot out. home: the craft is lost (pilot died or left) and goes back to its pad.
  function release(player, { home = false } = {}) {
    const craft = craftOf(player);
    if (!craft) return false;
    craft.occupant = null;
    if (home) toPad(craft);
    else Object.assign(craft, { x: player.x, y: player.y, z: player.z, yaw: player.rotY || 0, mode: 'landed', leftAt: now() });
    player.vehicle = null;
    player.vehicleMode = null;
    player.flying = false;
    announce();
    return true;
  }

  // A new race round: everyone is out and every craft is back on its pad.
  function reset(pilots) {
    for (const player of pilots) release(player, { home: true });
    crafts.forEach(toPad);
    announce();
  }

  // Called after an accepted move: the craft goes where its pilot goes.
  function onMove(player, data) {
    const craft = craftOf(player);
    if (!craft) return false;
    Object.assign(craft, { x: player.x, y: player.y, z: player.z, yaw: player.rotY || 0 });
    if (Rules.RAPTOR_MODES.has(data.vehicleMode)) craft.mode = data.vehicleMode;
    player.vehicleMode = craft.mode;
    player.flying = craft.mode !== 'landed';
    const ground = World.groundHeight(terrain, player.x, player.z);
    return World.isOnHeighlinerDeck(player.x, player.y, player.z) || player.y > ground + World.RAPTOR_AIRBORNE_HEIGHT; // out of the worm's reach
  }

  // Brings home craft that were left out in the desert.
  function tick() {
    let changed = false;
    for (const craft of crafts) {
      if (craft.occupant || !craft.leftAt || now() - craft.leftAt < RETURN_AFTER_MS) continue;
      toPad(craft);
      changed = true;
    }
    if (changed) announce();
    return changed;
  }

  return { crafts, state, board, exit, release, reset, onMove, tick };
}

module.exports = { createVehicles, BOARD_RANGE, RETURN_AFTER_MS };
