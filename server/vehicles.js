// The server tracks each aircraft, its pilot and where it rests. A craft stays where its pilot
// leaves it; it goes home when its pilot dies or leaves the game, and at the start of a round.
// A craft has health: weapons, flying into rock and touching another craft in the air wear it
// down. At zero it is destroyed with its pilot and is back on its pad after a while. The page
// only asks; every decision is made here.
const World = require('../shared/world');
const Rules = require('./game-rules');
const Tuning = require('../shared/tuning');
const Kit = require('../shared/thopter-kit');

const BOARD_RANGE = 19;          // units from the craft a player may board from

// onDestroyed({ craft, pilotId, attackerId, cause }) is told when a craft is destroyed, so the
// server can kill its pilot. later(fn, ms) is setTimeout unless a test replaces it.
function createVehicles({ terrain, broadcast, patrol = [], getPlayer = () => null, random = Math.random,
    onPatrolHit = () => {}, onReaction = () => {}, onDestroyed = () => {}, onPassengerExit = () => {},
    onLoaded = () => {}, onDelivery = () => false, onSpill = () => {},
    later = (fn, ms) => { setTimeout(fn, ms).unref(); } }) {
  const pads = [...World.aircraftPads(terrain), ...(terrain.caladan?.pads ?? [])];
  const crafts = pads.map(pad => ({ pad, id: pad.id, occupant: null, mode: 'landed',
    frame: Kit.frames[pad.model], ...World.craftWeapons(pad.model) }));
  const padPose = ({ pad }) => ({ x: pad.x, y: null, z: pad.z, yaw: pad.yaw, mode: 'landed' });
  const toPad = craft => Object.assign(craft, padPose(craft), {
    ...Kit.supplies(craft.pad.model), shield: Kit.newShield(), kick: null, nextSpecial: 0, nextDartAt: 0, fuelAt: null,
    health: craft.frame.hp, down: null, thumper: false, heat: 0, jammed: false, shots: [] });
  crafts.forEach(toPad);
  // The interceptors can be shot, but have no seats, pads or respawn timers.
  const combatants = [...crafts, ...patrol];

  // y is null while a craft sits on its pad: each page seats it on its own copy of the rock.
  const state = () => crafts.map(c => ({ id: c.id, model: c.pad.model, x: c.x, y: c.y, z: c.z, yaw: c.yaw, occupant: c.occupant, mode: c.occupant ? c.mode : 'landed',
    health: Math.max(0, Math.round(c.health)), down: Boolean(c.down), downCause: c.down?.cause, shield: { ...c.shield }, thumper: c.thumper,
    passengers: c.passengers?.map(p => p.id), ...stores(c) }));
  function stores(c) {
    return c.armed ? { weapon: c.weapon, ammo: c.ammo, payload: c.payload, fuel: c.fuel, cargo: c.cargo, bags: c.bags, thumper: c.thumper } : {};
  }
  const announce = () => broadcast('raptorState', state());
  const craftOf = player => (player ? crafts.find(c => c.occupant === player.id) : null);
  const passengerCraft = player => player?.vehicle === 'passenger' && crafts.find(c => c.passengers?.includes(player));

  function carry(craft, p) {
    Object.assign(p, { x: craft.x, y: heightOf(craft), z: craft.z, rotY: craft.yaw, vehicleMode: craft.mode,
      flying: craft.mode !== 'landed', surfaceType: 'air', vx: 0, vz: 0, noiseLevel: 0, signLevel: 0 });
  }

  function disembark(craft, p) {
    const seat = craft.passengers.indexOf(p);
    craft.passengers.splice(seat, 1);
    craft.bags -= p.spiceCarry || 0;
    // Put passengers beside the opposite skid from the pilot. A lost connection in flight
    // sets them down on the terrain below, with their own spice and equipment.
    const along = (seat - 1) * 4;
    const sin = Math.sin(craft.yaw), cos = Math.cos(craft.yaw);
    const x = craft.x - cos * Tuning.pilotStepOut + sin * along, z = craft.z + sin * Tuning.pilotStepOut + cos * along;
    const ground = World.groundHeight(terrain, x, z);
    const y = craft.mode === 'landed' ? Math.max(ground, heightOf(craft)) : ground;
    Object.assign(p, { vehicle: null, vehicleMode: null, flying: false, x, y, z,
      moveBudget: 3, lastMoveAt: Date.now(), surfaceType: 'rock' });
    onPassengerExit(p);
  }

  function spill(craft) {
    if (craft.cargo) onSpill(craft.x, craft.z, craft.cargo, craft.plumeCargo);
    craft.cargo = craft.plumeCargo = 0;
  }

  // Only a pilot can control a craft. Teammates may join a parked transport.
  function board(player, id) {
    const craft = crafts.find(c => c.id === id);
    if (!player || !craft || player.health <= 0 || player.vehicle || player.boatId) return 'dead';
    if (craft.down) return 'down';
    const riding = Boolean(craft.occupant);
    if (riding) {
      if (craft.weapon !== 'transport' || craft.mode !== 'landed' || craft.team !== player.team) return 'taken';
      if (craft.passengers.length >= Kit.bays(craft.pad.model, craft.thumper)) return 'full';
    }
    if (Math.hypot(player.x - craft.x, player.z - craft.z) > BOARD_RANGE) return 'far';
    if ((craft.y !== null || World.onCaladan(craft.x, craft.z)) && Math.abs(player.y - heightOf(craft)) > 9) return 'far';
    if (riding) {
      craft.passengers.push(player);
      craft.bags += player.spiceCarry || 0;
      player.vehicle = 'passenger';
      carry(craft, player);
    } else {
      craft.occupant = player.id;
      craft.team = player.team;
      craft.fuelAt = Date.now();
      craft.mode = 'landed';
      player.vehicle = craft.pad.model === 'lighter' ? 'lighter' : 'raptor';
      if (Kit.load(craft, player)) onLoaded(player);
      craft.bags = player.spiceCarry || 0;
    }
    player.shieldActive = false;
    player.raptorSupport = null;
    player.raptorDeparture = null;
    player.vehicleMode = 'landed';
    player.flying = false;
    player.harvest = null;
    announce();
    return null;
  }

  // Stepping out needs a landed craft, somewhere the pilot could also be standing on foot
  // (either on the Arrakis surface or on the Guild Heighliner's magnetic docking deck).
  function exit(player) {
    const craft = passengerCraft(player) || craftOf(player);
    if (!craft || craft.mode !== 'landed') return false;
    const deckY = World.heighlinerFloor(player.x, player.y, player.z);
    const onDeck = deckY > -Infinity && Math.abs(player.y - deckY) <= 6;
    const ground = World.groundHeight(terrain, player.x, player.z, player.y);
    if (!onDeck && player.y > ground + Rules.footCeiling(player, player, terrain)) return false;
    const pilot = craft.occupant === player.id;
    release(player, { home: craft.fuel === 0 });
    // The first walking packet starts beside a skid, not at the controls.
    if (pilot) player.moveBudget = Math.max(player.moveBudget, Tuning.pilotStepOut + 1);
    return true;
  }

  // Takes the pilot out. home: the craft is lost (pilot died or left) and goes back to its pad.
  function release(player, { home = false } = {}) {
    const ride = passengerCraft(player);
    if (ride) {
      disembark(ride, player);
      announce();
      return true;
    }
    const craft = craftOf(player);
    if (!craft) return false;
    while (craft.passengers?.length) disembark(craft, craft.passengers.at(-1));
    craft.kick = null;
    if (craft.shield.active) Kit.toggleShield(craft.shield);
    craft.occupant = null;
    craft.bags = 0;
    if (home) { spill(craft); toPad(craft); }
    else Object.assign(craft, { x: player.x, y: player.y, z: player.z, yaw: player.rotY || 0, mode: 'landed' });
    player.vehicle = null;
    player.vehicleMode = null;
    player.flying = false;
    announce();
    return true;
  }

  // A Lighter left on the Guild deck can strand everyone on the ground.
  // Preserve damage and fuel. Never move cargo to a bank on a pilot's behalf.
  function recall() {
    for (const craft of crafts) {
      if (!craft.occupant && !craft.down && !craft.cargo) Object.assign(craft, padPose(craft));
    }
  }

  // A new race round: everyone is out and every craft is back on its pad.
  function reset(pilots) {
    for (const craft of crafts) craft.cargo = craft.plumeCargo = 0;
    for (const player of pilots) release(player, { home: true });
    crafts.forEach(toPad);
    announce();
  }

  // Check altitude too. A pilot flying over a pad cannot reload by sending "landed".
  function refit(player, weapon, thumper) {
    const craft = craftOf(player);
    if (!craft?.armed || craft.down || craft.mode !== 'landed' || player.health <= 0) return false;
    const workshop = terrain.city && Kit.atField(player);
    if (!workshop && (weapon !== undefined || thumper !== undefined || !Kit.padAt(player, pads, player.team) ||
        Math.abs(player.y - World.groundHeight(terrain, player.x, player.z, player.y)) > 8)) return false;
    if (weapon !== undefined && (!Kit.choices.includes(weapon) || Kit.refitBlocked(craft, weapon))) return false;
    const changingRack = thumper !== undefined && thumper !== craft.thumper;
    if (changingRack) {
      if (typeof thumper !== 'boolean' || (thumper && !Kit.canFitThumper(craft))) return false;
      craft.thumper = thumper;
    }
    const changed = Kit.service(craft, weapon);
    const loaded = Kit.load(craft, player);
    if (loaded) {
      craft.bags -= loaded;
      onLoaded(player);
    }
    const delivered = !workshop && craft.cargo && onDelivery(player, craft.cargo, craft.plumeCargo);
    if (delivered) craft.cargo = craft.plumeCargo = 0;
    if (changed || loaded || delivered || changingRack) announce();
    return true;
  }

  // Called after an accepted move: the craft goes where its pilot goes.
  function onMove(player, data, now = Date.now()) {
    const craft = craftOf(player);
    if (!craft) return false;
    const fuel = craft.fuel;
    Kit.burn(craft, Math.max(0, now - (craft.fuelAt ?? now)) / 1000);
    if (fuel > 0 && craft.fuel === 0) {
      craft.emptyAt = now;
      craft.emptyHeight = player.y;
    }
    craft.fuelAt = now;
    Object.assign(craft, { x: player.x, y: player.y, z: player.z, yaw: player.rotY || 0 });
    if (Rules.RAPTOR_MODES.has(data.vehicleMode)) craft.mode = data.vehicleMode;
    player.vehicleMode = craft.mode;
    player.flying = craft.mode !== 'landed';
    for (const p of craft.passengers || []) carry(craft, p);
    if (!player.flying) craft.kick = null;
    if (!player.flying && craft.armed) refit(player);
    // Two craft that touch while either is flying destroy each other.
    for (const other of crafts) {
      if (other === craft || other.down) continue;
      if (craft.mode === 'landed' && !(other.occupant && other.mode !== 'landed')) continue;
      const otherY = other.y ?? World.groundHeight(terrain, other.x, other.z);
      const size = (craft.frame.size + other.frame.size) / 2;
      if (Math.hypot(craft.x - other.x, craft.z - other.z) > Tuning.raptorRamRange * size ||
          Math.abs(craft.y - otherY) > Tuning.raptorRamHeight * size) continue;
      const otherPilot = other.occupant;
      destroy(other, player.id, 'ram');
      destroy(craft, otherPilot || player.id, 'ram');
      return false;
    }
    const ground = World.groundHeight(terrain, player.x, player.z, player.y);
    return World.isOnHeighlinerDeck(player.x, player.y, player.z) || player.y > ground + Tuning.raptorWormReach; // high enough to be out of the worm's reach
  }

  const heightOf = craft => craft.y ?? (craft.id === 'arrakeen' ? Kit.field.y : World.groundHeight(terrain, craft.x, craft.z));

  // Checks an attack on a craft with the same rules as an attack on a player, aimed at the part
  // of the hull nearest the attacker or anywhere along its length. Returns the damage, or 0.
  function strike(attacker, craft, type, now = Date.now()) {
    if (!attacker || !craft || craft.down || attacker.health <= 0 || attacker.vehicle) return 0;
    if (type === 'knife' || type === 'maula') return 0;
    const sin = Math.sin(craft.yaw), cos = Math.cos(craft.yaw), y = heightOf(craft);
    const dx = attacker.x - craft.x, dz = attacker.z - craft.z;
    const clamp = (v, limit) => Math.max(-limit, Math.min(limit, v));
    const size = craft.frame.size;
    const along = clamp(dx * sin + dz * cos, Tuning.raptorHullHalfLength * size);
    const across = clamp(dx * cos - dz * sin, Tuning.raptorHullHalfWidth * size);
    const points = [[along, across], [0, 0], [-10 * size, 0], [-5 * size, 0], [5 * size, 0], [10 * size, 0]];
    for (const [a, c] of points) {
      const target = { id: `raptor:${craft.id}`, health: 1, x: craft.x + sin * a + cos * c, y, z: craft.z + cos * a - sin * c };
      const damage = Rules.hit(attacker, target, type, terrain, now);
      if (damage > 0) return damage;
    }
    return 0;
  }

  function toggleShield(player) {
    const craft = craftOf(player);
    if (!craft || craft.down || player.health <= 0 || !Kit.toggleShield(craft.shield)) return false;
    announce();
    return true;
  }

  function stepShields(dt) {
    for (const c of crafts) {
      if (c.down) continue;
      const active = c.shield.active;
      Kit.stepShield(c.shield, dt);
      if (active && !c.shield.active) announce();
    }
  }

  // A craft on fire loses hull until it is destroyed. A pilot who lands and gets out lives.
  function stepFire(dt) {
    for (const c of crafts) {
      const amount = Kit.fireDamage(c, dt);
      if (!amount) continue;
      const shown = Math.round(c.health);
      c.health = Math.max(0, c.health - amount);
      if (c.health <= 0) destroy(c, c.lastHitBy ?? c.occupant, 'fire');
      else if (Math.round(c.health) !== shown) announce();
    }
  }

  const center = c => ({ x: c.x, y: heightOf(c) + Tuning.raptorHullHeight * c.frame.size / 2, z: c.z });
  function react(shield, attackerId) {
    const pilot = getPlayer(attackerId);
    const craft = crafts.find(c => c.occupant === attackerId);
    if (!craft && !pilot) return;
    const gunner = craft ? center(craft) : { x: pilot.x, y: pilot.y + (pilot.crouching ? 2 : 3.3), z: pilot.z };
    const result = Kit.reaction(gunner, shield, random);
    if (pilot) pilot.reactionUntil = Date.now() + Tuning.holtzmanLockMs;
    if (result.points.length) {
      for (const c of combatants) {
        if (!c.down) damage(c, Kit.reactionDamage(center(c), result.points), attackerId, 'atomic_holtzman');
      }
    }
    onReaction(result, attackerId);
  }

  function damage(craft, amount, attackerId, cause) {
    if (!craft || craft.down || !(amount > 0)) return false;
    if (craft.patrol && attackerId) onPatrolHit(attackerId);
    const hit = Kit.shieldHit(craft, amount, cause);
    if (hit.detonate) {
      react(center(craft), attackerId);
      if (!craft.down && !craft.patrol) announce();
      return true;
    }
    craft.health = Math.max(0, craft.health - hit.damage);
    if (hit.damage && attackerId) craft.lastHitBy = attackerId;
    if (craft.patrol) {
      craft.down = craft.health === 0;
      if (craft.down) {
        craft.downCause = cause;
        craft.shield.active = false;
      }
      return true; // The next patrol snapshot includes hull damage.
    }
    if (craft.health <= 0) destroy(craft, attackerId, cause);
    else announce();
    return true;
  }

  // The craft blows up where it is, its pilot with it, and comes back on its pad later.
  function destroy(craft, attackerId, cause) {
    if (!craft || craft.down) return;
    const pilotId = craft.occupant;
    const passengerIds = (craft.passengers || []).map(p => p.id);
    for (const p of craft.passengers || []) Object.assign(p, { vehicle: null, vehicleMode: null, flying: false });
    craft.passengers = [];
    spill(craft);
    const down = craft.down = { cause };
    craft.lastHitBy = null;
    craft.shield.active = false;
    Object.assign(craft, { occupant: null, mode: 'landed', health: 0, y: heightOf(craft) });
    announce();
    later(() => {
      if (craft.down !== down) return; // already reset by a new round
      toPad(craft);
      announce();
    }, Tuning.raptorRespawnSeconds * 1000);
    onDestroyed({ craft, pilotId, passengerIds, attackerId, cause });
  }

  // The worm comes up at point: it swallows every empty craft within radius that sits on sand
  // away from its pad. A craft with a pilot goes when the worm takes the pilot.
  function wormStrike(point, radius, isSand) {
    for (const craft of crafts) {
      if (craft.down || craft.occupant || craft.y === null) continue;
      if (Math.hypot(craft.x - point.x, craft.z - point.z) > radius || !isSand(craft.x, craft.z)) continue;
      if (craft.y > World.groundHeight(terrain, craft.x, craft.z) + Tuning.raptorWormReach) continue;
      destroy(craft, 'worm', 'worm');
    }
  }

  return { crafts, combatants, state, stores, announce, board, exit, release, reset, recall, onMove, refit, craftOf, passengerCraft, toggleShield, stepShields, stepFire, react, strike, damage, destroy, wormStrike };
}

// Rejoining cancels the pending recall, even if the room empties again a
// moment later. Never take away a craft that someone can still get back to.
function createTransportRecall(players, vehicles, boats, grace) {
  let timer;
  return function occupancyChanged() {
    clearTimeout(timer);
    if (players.size) return;
    timer = setTimeout(() => {
      if (players.size) return;
      vehicles.recall();
      boats.reset(players);
    }, grace);
    timer.unref();
  };
}

module.exports = { createVehicles, createTransportRecall, BOARD_RANGE };
