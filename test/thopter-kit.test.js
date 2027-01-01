const test = require('node:test');
const assert = require('node:assert/strict');
const Kit = require('../shared/thopter-kit');
const World = require('../shared/world');
const Tuning = require('../shared/tuning');
const { createVehicles } = require('../server/vehicles');
const { createRaptorWeapons } = require('../server/raptor-weapons');

const ahead = { x: 0, y: 0, z: 1 };
function setup(model = 'dragonfly', hooks = {}) {
  const terrain = World.createTerrain(0xabcdef);
  terrain.city = World.CONFIG.arrakeen;
  const events = [], players = new Map();
  const broadcast = (type, data) => events.push([type, structuredClone(data)]);
  const v = createVehicles({ terrain, broadcast, getPlayer: id => players.get(id), later() {}, ...hooks });
  const pilot = { id: 'pilot', team: 'fremen', health: 100, spiceCarry: 7, rotY: 0 };
  const craft = v.crafts.find(c => c.pad.model === model);
  const target = v.crafts.find(c => c !== craft);
  const home = craft.pad;
  Object.assign(pilot, { x: home.x, y: World.groundHeight(terrain, home.x, home.z), z: home.z });
  players.set(pilot.id, pilot);
  const w = createRaptorWeapons({ terrain, vehicles: v, players, broadcast, surfaceAt: () => 'sand',
    hurt: (id, amount) => events.push(['hurt', id, amount]), detonate: t => events.push(['atomic', t.id]) });
  assert.equal(v.board(pilot, home.id), null);
  let now = craft.fuelAt;
  const move = (mode, pos, ms = 100) => {
    Object.assign(pilot, pos);
    v.onMove(pilot, { vehicleMode: mode }, now += ms);
  };
  const fly = () => {
    move('glide', { x: -450, z: -450, y: 155 });
    Object.assign(target, { x: pilot.x, y: pilot.y, z: pilot.z + 150, yaw: 0 });
  };
  return { v, w, pilot, craft, target, events, players, move, fly, home: { x: pilot.x, y: pilot.y, z: pilot.z } };
}

test('all thopters refit for free on the Arrakeen field, never in flight or at a base', () => {
  for (const model of ['raptor', 'dragonfly', 'dragonfly-solo']) {
    const { v, pilot, craft, move, home } = setup(model);
    const solo = model === 'dragonfly-solo';
    assert.equal(craft.weapon, solo ? 'scout' : model === 'raptor' ? 'missile' : 'lasgun');
    assert.equal(v.refit(pilot, 'mine'), false);
    move('glide', Kit.field);
    assert.equal(v.refit(pilot, 'mine'), false);
    move('landed', { ...Kit.field, y: Kit.field.y + 12 });
    assert.equal(v.refit(pilot, 'mine'), false);
    move('landed', Kit.field);
    assert.equal(v.refit(pilot, '__proto__'), false);
    assert.equal(v.refit(pilot, 'rifle'), false);
    assert.equal(v.refit(pilot, 'cannon'), true);
    assert.equal(craft.payload, solo ? 10 : 20);
    assert.equal(v.refit(pilot, 'mine'), true);
    assert.equal(pilot.spiceCarry, 7);
    assert.equal(craft.payload, solo ? 2 : 5);
    move('jet', { y: 160 });
    craft.ammo = 4;
    craft.payload--;
    move('landed', { x: -450, z: -450, y: 40 }, 15000);
    assert.ok(craft.fuel < 85);
    assert.equal(craft.ammo, 4);
    move('landed', home);
    assert.deepEqual(v.stores(craft), { weapon: 'mine', ammo: solo ? 128 : 192, payload: solo ? 2 : 5, fuel: 100, cargo: 0, bags: 7, thumper: false });
    v.reset([pilot]);
    for (const [key, value] of Object.entries(Kit.supplies(model))) assert.deepEqual(craft[key], value);
  }
  const { v, pilot, move } = setup('lighter');
  move('landed', Kit.field);
  assert.equal(v.refit(pilot, 'mine'), false);
});

test('speed and endurance depend on both airframe and loadout', () => {
  for (const model of ['raptor', 'dragonfly', 'dragonfly-solo']) {
    const craft = { armed: true, mode: 'jet', pad: { model }, ...Kit.supplies(model) };
    let speed = Infinity, fuel = Infinity;
    for (const weapon of ['scout', 'mine', 'lasgun', 'cannon', 'missile']) {
      Kit.service(craft, weapon);
      Kit.burn(craft, 10);
      const max = Kit.performance(craft).boost;
      assert.ok(max < speed && craft.fuel < fuel);
      assert.ok(Kit.performance(craft).cruise < max);
      speed = max;
      fuel = craft.fuel;
    }
  }
  const clean = model => Kit.performance({ ...Kit.supplies(model), pad: { model }, weapon: 'scout', payload: 0 });
  assert.ok(clean('raptor').boost > clean('dragonfly').boost);
  assert.ok(clean('dragonfly-solo').boost > clean('raptor').boost);
});

test('both bases have a separate Solo with a shorter range, smaller target and no transport or cargo bays', () => {
  const { v, w, pilot, craft, move, fly } = setup('dragonfly-solo');
  for (const team of ['fremen', 'harkonnen']) {
    const pad = World.RAPTOR_PADS.find(p => p.id === team + '-dragonfly-solo');
    assert.equal(Kit.padAt(pad, World.RAPTOR_PADS, team), pad);
    assert.equal(Kit.padAt(pad, World.RAPTOR_PADS, team === 'fremen' ? 'harkonnen' : 'fremen'), undefined);
    for (const other of World.RAPTOR_PADS) {
      if (other !== pad) assert.ok(Math.hypot(pad.x - other.x, pad.z - other.z) > 30);
    }
  }
  const mid = v.crafts.find(c => c.pad.model === 'dragonfly');
  Kit.service(mid, 'scout');
  assert.ok(craft.frame.size < mid.frame.size && craft.health < mid.health);
  assert.equal(Kit.hold(craft.pad.model), 0);
  move('landed', Kit.field);
  for (const kit of ['cargo', 'transport']) assert.equal(v.refit(pilot, kit), false);
  assert.equal(v.refit(pilot, undefined, true), false);
  assert.equal(pilot.spiceCarry, 7);
  assert.equal(v.board({ ...Kit.field, id: 'friend', team: 'fremen', health: 100 }, craft.id), 'taken');
  assert.equal(craft.weapon, 'scout');
  for (const [weapon, payload] of [['missile', 3], ['lasgun', 27], ['scout', 0]]) {
    assert.ok(v.refit(pilot, weapon));
    assert.equal(craft.payload, payload);
  }
  fly();
  const shot = w.fire(pilot, { shot: 1, direction: ahead });
  assert.ok(shot && shot.z - craft.z < Tuning.raptorGunForward);
  assert.equal(craft.ammo, 127);
  const range = source => {
    const c = { ...source, mode: 'jet', bags: 0, ammo: source.frame.rounds };
    let distance = 0;
    for (let i = 0; c.fuel > 0 && i < 2000; i++) {
      distance += Kit.performance(c).boost * 0.1;
      Kit.burn(c, 0.1);
    }
    assert.equal(c.fuel, 0);
    return distance;
  };
  assert.ok(range(craft) < range(mid));
});

test('a lighter aircraft gains response and endurance as it spends ammunition and drops its canister', () => {
  const { v, w, pilot, craft, move, home } = setup('raptor');
  assert.equal(craft.thumper, false);
  assert.equal(v.refit(pilot, undefined, true), false);
  move('landed', Kit.field);
  const before = Kit.performance(craft);
  assert.ok(v.refit(pilot, undefined, true));
  const loaded = Kit.performance(craft);
  assert.equal(loaded.kg - before.kg, Kit.thumperKg);
  assert.ok(loaded.burn > before.burn && loaded.boost < before.boost && loaded.response < before.response);
  move('hover', { y: Kit.field.y + 55 });
  assert.equal(v.refit(pilot, undefined, false), false);
  assert.ok(w.drop(pilot, Kit.field).seconds > 0);
  assert.equal(w.drop(pilot, Kit.field).refused, 'empty');
  const full = Kit.performance(craft);
  assert.ok(w.special(pilot, ahead));
  assert.equal(Math.round(full.kg - Kit.performance(craft).kg), 32);
  assert.ok(Kit.performance(craft).burn < full.burn);
  move('landed', home);
  move('landed', Kit.field);
  assert.equal(craft.thumper, false);
  assert.equal(craft.payload, 6);
});

test('boarding transfers bags and plume spice into a persistent hold and only a home landing scores it', () => {
  for (const model of ['dragonfly', 'raptor']) {
    const bank = [], drops = [];
    const { v, pilot, craft, move, home } = setup(model, {
      onDelivery: (p, amount, plume) => bank.push([amount, plume]),
      onSpill: (x, z, amount) => drops.push(amount),
    });
    pilot.plumeCarry = 3;
    move('landed', Kit.field);
    assert.ok(v.refit(pilot, 'cargo'));
    assert.deepEqual([craft.cargo, craft.plumeCargo, pilot.spiceCarry, pilot.plumeCarry], [7, 3, 0, 0]);
    const max = model === 'raptor' ? 30 : 20;
    for (let count = 0; count < max / 10; count++) {
      assert.ok(v.exit(pilot));
      pilot.spiceCarry = 10;
      assert.equal(v.board(pilot, craft.id), null);
    }
    assert.deepEqual([craft.cargo, pilot.spiceCarry], [max, 7]);
    assert.equal(v.refit(pilot, 'lasgun'), false);
    assert.equal(v.refit(pilot, undefined, true), false);
    move('hover', { ...home, y: home.y + 40 });
    move('landed', { ...home, y: home.y + 40 });
    assert.equal(bank.length, 0);
    move('landed', home);
    assert.deepEqual(bank, [[max, 3]]);
    assert.equal(craft.cargo, 0);
    assert.equal(craft.plumeCargo, 0);
    move('landed', Kit.field);
    v.destroy(craft, 'pilot', 'crash');
    assert.deepEqual(drops, [7]);
    assert.equal(craft.cargo, 0);
  }
});

test('only landed transports take teammates, passengers follow the pilot and cannot fire or change kits', () => {
  for (const model of ['raptor', 'dragonfly']) {
    const exits = [], kills = [];
    const { v, w, craft, pilot, move, home } = setup(model, {
      onPassengerExit: p => exits.push(p.id), onDestroyed: data => kills.push(...data.passengerIds),
    });
    const rider = id => ({ id, health: 100, team: pilot.team, spiceCarry: 1, ...Kit.field });
    move('landed', Kit.field);
    assert.ok(v.refit(pilot, 'transport'));
    assert.equal(v.board({ ...rider('enemy'), team: 'harkonnen' }, craft.id), 'taken');
    const seats = model === 'raptor' ? 3 : 2;
    const people = Array.from({length: seats}, (_, i) => rider('seat' + i));
    const first = people[0];
    for (const p of people) assert.equal(v.board(p, craft.id), null);
    assert.equal(v.board(rider('extra'), craft.id), 'full');
    assert.deepEqual(v.state().find(s => s.id === craft.id).passengers, people.map(p => p.id));
    assert.ok(!v.refit(pilot, 'scout') && !v.refit(first, 'mine'));
    assert.ok(!v.refit(pilot, undefined, true));
    move('glide', { x: 330, y: 180, z: 140 });
    assert.equal(v.board(rider('late'), craft.id), 'taken');
    assert.deepEqual([first.x, first.y, first.z], [330, 180, 140]);
    assert.equal(w.fire(first, { shot: 1, direction: ahead }), null);
    assert.equal(v.exit(first), false);
    move('landed', home);
    assert.ok(v.exit(first));
    assert.equal(first.vehicle, null);
    assert.ok(v.exit(pilot));
    assert.equal(exits.length, seats);
    assert.equal(craft.passengers.length, 0);
    assert.equal(v.board(pilot, craft.id), null);
    assert.equal(v.board(first, craft.id), null);
    v.destroy(craft, 'enemy', 'missile');
    assert.deepEqual(kills, [first.id]);
    assert.equal(first.vehicle, null);
  }
});

test('the server spends only valid shots, honors cooldowns and refuses empty tanks', () => {
  const { w, v, craft, pilot, fly, move } = setup();
  assert.equal(w.special(pilot, ahead, 1000), false);
  fly();
  craft.ammo = 1;
  assert.equal(w.fire(pilot, { shot: 1, direction: { ...ahead, x: 7 } }, 1000), null);
  assert.equal(craft.ammo, 1);
  assert.ok(w.fire(pilot, { shot: 2, direction: ahead }, 1000));
  assert.equal(w.fire(pilot, { shot: 3, direction: ahead }, 2000), null);
  assert.equal(w.special(pilot, { x: 0, y: 0, z: -1 }, 1000), false);
  assert.equal(w.special(pilot, ahead, 1200), true);
  assert.equal(w.special(pilot, ahead, 1210), false);
  assert.equal(craft.payload, Kit.weapons.lasgun.capacity - 1);
  move('hover', {}, 300000);
  assert.equal(craft.fuel, 0);
  assert.equal(w.special(pilot, ahead, 4000), false);
  move('landed', { y: World.groundHeight(World.createTerrain(0xabcdef), pilot.x, pilot.z) });
  assert.equal(v.exit(pilot), true);
  assert.equal(craft.fuel, 100);
  assert.equal(craft.x, craft.pad.x);
});

test('aircraft and shoulder launchers prefer a visible enemy over screened or friendly hulls', () => {
  const { craft, fly } = setup('raptor');
  fly();
  const origin = { x: craft.x, y: craft.y + Tuning.raptorGunHeight * craft.frame.size, z: craft.z };
  const screened = { ...origin, id:'ridge', hull:{}, z:origin.z + 180 };
  const friendly = { ...screened, id:'crawler', hull:{friendlyObjective:true}, x:origin.x + 2 };
  const clear = { ...screened, id:'scout', x:origin.x + 9 };
  const visible = (_, target) => target !== screened;
  for (const targets of [[screened, friendly, clear], [clear, friendly, screened], [screened, friendly]]) {
    const expected = targets.includes(clear) ? clear.id : undefined;
    assert.equal(Kit.launch(craft, ahead, targets, 1, visible).lock, expected);
    assert.equal(Kit.footShot('pilot', origin, ahead, 2, 'hammer', targets, visible).lock, expected);
    assert.equal(Kit.lock(origin, ahead, targets, craft.id, undefined, visible)?.id, expected);
  }
});

test('a missile tracks a moving hull, detonates once and cannot be claimed as a gun hit', () => {
  const { w, pilot, craft, target, events, fly } = setup('raptor');
  fly();
  assert.ok(w.special(pilot, ahead, 1000));
  const shot = w.snapshot()[0];
  assert.equal(shot.lock, target.id);
  assert.equal(w.hitCraft(pilot, target, shot.id, 1800), 0);
  for (let i = 0; i < 60; i++) { target.x += 0.8; w.tick(1 / 30); }
  assert.equal(target.health, target.frame.hp - Kit.weapons.missile.hull);
  assert.equal(craft.health, Tuning.raptorHealth);
  assert.equal(w.snapshot().length, 0);
  assert.equal(events.filter(([type]) => type === 'thopterImpact').length, 1);
});

test('a mine arms behind its owner, triggers on another craft and is cleared on restart', () => {
  const { w, v, craft, pilot, target, move, fly } = setup();
  move('landed', Kit.field);
  v.refit(pilot, 'mine');
  fly();
  assert.ok(w.special(pilot, ahead, 1000));
  const mine = w.snapshot()[0];
  assert.ok(mine.z < pilot.z);
  Object.assign(target, { x: mine.x + 9, y: mine.y, z: mine.z });
  w.tick(0.8);
  assert.equal(target.health, target.frame.hp);
  w.tick(0.2);
  assert.equal(target.health, target.frame.hp - Kit.weapons.mine.hull);
  // The owner is still hovering beside it, so is caught in the blast, though less than the craft that set it off.
  assert.ok(craft.health < craft.frame.hp && craft.frame.hp - craft.health < target.frame.hp - target.health, 'owner hull ' + craft.health);
  assert.ok(w.special(pilot, ahead, 3000));
  w.reset();
  assert.deepEqual(w.snapshot(), []);
});

test('the mounted lasgun strikes the nearest target instantly and reacts with shields', () => {
  const { w, pilot, players, target, events, fly } = setup();
  fly();
  const walker = { id: 'walker', health: 100, x: pilot.x, y: pilot.y, z: pilot.z + 70 };
  players.set(walker.id, walker);
  w.special(pilot, ahead, 1000);
  assert.deepEqual(events.at(-1), ['hurt', walker.id, Kit.weapons.lasgun.foot]);
  walker.shieldActive = true;
  w.special(pilot, ahead, 1500);
  assert.deepEqual(events.at(-1), ['atomic', walker.id]);
  assert.equal(target.health, target.frame.hp);
  players.delete(walker.id);
  w.special(pilot, ahead, 2000);
  assert.equal(target.health, target.frame.hp - Kit.weapons.lasgun.hull);
  assert.equal(w.snapshot().length, 0);
});

test('Arrakeen walls stop fire online while the main gate stays open', () => {
  const Rules = require('../server/game-rules');
  const terrain = World.createTerrain(0xabcdef);
  const city = terrain.city = World.CONFIG.arrakeen;
  const clear = offset => Rules.visible(terrain,
    { x: city.x + offset, y: city.y, z: city.z + 190 },
    { x: city.x + offset, y: city.y, z: city.z + 126 });
  assert.equal(clear(-140), true);
  assert.equal(clear(-100), false);
  assert.ok(Rules.footCeiling({}, { x: city.x, z: city.z + 154 }, terrain) > 30);
  for (const offset of [-140, -100]) {
    const { w, pilot, target, move } = setup('raptor');
    const x = city.x + offset, y = city.y;
    move('glide', { x, y, z: city.z + 190, rotY: Math.PI });
    Object.assign(target, { x, y, z: city.z + 126, yaw: 0 });
    assert.ok(w.special(pilot, { x: 0, y: 0, z: -1 }, 1000));
    assert.equal(w.snapshot()[0].lock, offset === -140 ? target.id : undefined);
  }
});

test('only the pilot controls a vehicle shield, including on the Lighter, and exiting preserves its charge', () => {
  for (const model of Object.keys(Kit.frames)) {
    const { v, pilot, craft } = setup(model);
    assert.equal(craft.shield.active, false);
    assert.equal(v.toggleShield({ id: 'rider', vehicle: 'passenger', health: 100 }), false);
    assert.equal(v.toggleShield(pilot), true);
    assert.equal(pilot.shieldActive, false);
    v.stepShields(3);
    const snapshot = v.state().find(c => c.id === craft.id);
    assert.deepEqual(snapshot.shield, { active: true, charge: .75, hits: 0, delay: 0 });
    v.release(pilot);
    assert.equal(craft.shield.active, false);
    assert.equal(craft.shield.charge, .75);
    assert.ok(snapshot.shield.active, 'a previous snapshot stays independent');
    v.reset([]);
    assert.deepEqual(craft.shield, Kit.newShield());
  }
});

test('only operating time drains a field, conventional hits cannot break it', () => {
  const { v, pilot, craft, w, fly } = setup();
  fly();
  const hp = craft.health, ammo = craft.payload;
  v.toggleShield(pilot);
  assert.equal(w.special(pilot, ahead, 1000), false, 'own lasgun interlock');
  assert.equal(craft.payload, ammo);
  v.damage(craft, 10, pilot.id, 'crash');
  assert.equal(craft.health, hp - 10);
  assert.equal(craft.shield.charge, 1);
  v.damage(craft, Kit.weapons.missile.hull, 'other', 'missile');
  assert.equal(craft.health, hp - 10);
  v.damage(craft, 18, 'other', 'raptorGuns');
  assert.equal(craft.health, hp - 10);
  assert.equal(craft.shield.hits, 2);
  assert.equal(craft.shield.active, true);
  assert.equal(craft.shield.charge, 1);
  v.stepShields(12);
  assert.equal(craft.shield.active, false);
  v.stepShields(2.5);
  assert.equal(craft.shield.charge, 0);
  v.stepShields(3.9);
  assert.equal(v.toggleShield(pilot), false);
  v.stepShields(.2);
  assert.equal(v.toggleShield(pilot), true);
  for (let i = 0; i < 100; i++) v.stepShields(1 / 30);
  assert.equal(craft.shield.active, false, 'idle drain');
  assert.equal(craft.health, hp - 10);
});

test('beam on raised field causes a single 3D blast, including the firing ship at close range', () => {
  for (const distance of [30, 52.5, 90]) {
    const blasts = [], kills = [];
    const { v, pilot, craft, target, w, fly } = setup('dragonfly', {
      random: (() => { const rolls = [.5, Math.sqrt(.75 / 1.75)]; return () => rolls.shift(); })(),
      onReaction: ({ points }, id) => blasts.push({ point: points[0], id }),
      onDestroyed: e => kills.push(e.craft.id),
    });
    fly();
    target.z = craft.z + distance;
    const above = v.crafts.find(c => c !== target && c !== craft);
    Object.assign(above, { x: target.x, z: target.z, y: target.y + 90 });
    Kit.toggleShield(target.shield);
    assert.ok(w.special(pilot, ahead, 1000));
    assert.equal(blasts.length, 1);
    assert.equal(blasts[0].point.z, target.z);
    assert.equal(blasts[0].id, pilot.id);
    assert.ok(target.down);
    assert.equal(above.health, above.frame.hp);
    assert.equal(Math.round(craft.health), distance === 30 ? 0 : craft.frame.hp - (distance === 52.5 ? 40 : 0));
    assert.equal(kills.length, distance === 30 ? 2 : 1);
  }
});

test('shield contact percentages and independent yields at both ends of a beam', () => {
  const gun = { x: 0, y: 0, z: 0 }, shield = { ...gun, z: 300 };
  const count = { none: 0, shield: 0, gunner: 0, both: 0 };
  for (let i = 0; i < 100; i++) {
    const { outcome } = Kit.reaction(gun, shield, () => (i + .5) / 100);
    count[outcome]++;
  }
  assert.deepEqual(count, { none: 40, shield: 30, gunner: 15, both: 15 });
  const rolls = [.99, 0, .999];
  const { points } = Kit.reaction(gun, shield, () => rolls.shift());
  assert.equal(points.length, 2);
  assert.equal(Kit.reactionDamage({ ...shield, y: 40 }, points), 0);
  assert.equal(Kit.reactionDamage({ ...gun, y: 40 }, points), 999);
  assert.equal(Kit.reactionDamage({ ...gun, y: 100 }, points), Kit.reactionDamage({ ...gun, y: 100 }, [...points, ...points]));
});

test('a long-range lasgun hit resolves once, even if both ships explode or the field holds', () => {
  for (const [roll, outcome, shooterDown, targetDown] of [
    [.39, 'none', false, false], [.4, 'shield', false, true], [.7, 'gunner', true, false], [.85, 'both', true, true],
  ]) {
    const events = [];
    const { pilot, craft, target, v, w, fly } = setup('dragonfly', {
      random: () => roll, onReaction: result => events.push(result),
    });
    fly();
    target.z = craft.z + 260;
    Kit.toggleShield(target.shield);
    assert.ok(w.special(pilot, ahead));
    assert.equal(events.length, 1);
    assert.equal(events[0].outcome, outcome);
    assert.equal(Boolean(craft.down), shooterDown);
    assert.equal(Boolean(target.down), targetDown);
    for (const c of v.state()) {
      assert.equal(c.downCause, c.down ? 'atomic_holtzman' : undefined);
    }
    if (!targetDown) {
      assert.equal(target.health, target.frame.hp);
      assert.equal(target.shield.charge, 1);
      assert.ok(target.shield.active);
    }
    assert.ok(!w.special(pilot, ahead, Date.now() + 600));
  }
});

test('cannon and rifle rounds travel, drop consistently, cannot home and have no splash', () => {
  for (const kind of ['rifle', 'cannon']) {
    const spec = Kit.projectiles[kind];
    const p = { id: 1, kind, d: { ...ahead }, age: 0, x: 0, y: 100, z: 0 };
    const preview = structuredClone(p);
    const victim = { id: 2, x: 0, y: 94, z: spec.velocity };
    for (let i = 0; i < 10; i++) assert.equal(Kit.advance(p, .1, [], () => 0), null);
    Kit.advance(preview, 1, []);
    assert.ok(Math.abs(p.y - 94) < 1e-6 && Math.abs(preview.y - p.y) < 1e-6);
    assert.ok(Math.abs(p.z - spec.velocity) < 1e-6);
    assert.ok(Kit.advance(p, .01, [victim], () => 0).hit);
    assert.equal(Kit.damage(p, victim, { ...victim, id: 3 }), 0);
  }
});

test('repeated cannon hits flash the shield without draining it or triggering a Holtzman roll', () => {
  const { w, pilot, craft, target, fly } = setup('dragonfly', { random() { assert.fail('unexpected feedback'); } });
  fly();
  assert.ok(Kit.service(craft, 'cannon'));
  Kit.toggleShield(target.shield);
  assert.ok(w.special(pilot, ahead, 1000));
  assert.equal(w.snapshot()[0].lock, undefined);
  w.tick(.15);
  assert.equal(target.shield.hits, 0);
  w.tick(.3);
  assert.equal(target.shield.hits, 1);
  assert.equal(target.health, target.frame.hp);
  assert.ok(w.special(pilot, ahead, 1800));
  w.tick(.45);
  assert.equal(target.shield.active, true);
  assert.equal(target.shield.hits, 2);
  assert.equal(target.shield.charge, 1);
  assert.equal(target.health, target.frame.hp);
  assert.equal(craft.payload, 18);
});

test('server verifies rifle ammo, weapon, origin, direction, cooldown and shields', () => {
  const { w, pilot, target, players, fly } = setup();
  fly();
  const walker = { id: 'sniper', x: pilot.x, y: pilot.y, z: pilot.z + 25, health: 100, rifleAmmo: 2, equipped: 'maula' };
  players.set(walker.id, walker);
  assert.ok(!w.fireRifle(walker, ahead));
  walker.equipped = 'rifle';
  assert.ok(!w.fireRifle(walker, { ...ahead, x: Infinity }));
  assert.ok(!w.fireRifle(walker, { ...ahead, y: 12 }));
  assert.ok(!w.fireRifle({ ...walker, vehicle: 'pilot' }, ahead));
  assert.ok(w.fireRifle(walker, ahead, 1000));
  assert.ok(!w.fireRifle(walker, ahead, 1100));
  assert.equal(w.snapshot()[0].y, walker.y + 3.3);
  w.tick(.5);
  assert.equal(target.health, target.frame.hp - Kit.rifle.hull);
  Kit.toggleShield(target.shield);
  assert.ok(w.fireRifle(walker, ahead, 1500));
  w.tick(.5);
  assert.equal(target.shield.hits, 1);
  assert.equal(target.health, target.frame.hp - Kit.rifle.hull);
  assert.ok(!w.fireRifle(walker, ahead, 2000));
});

test('a missile moves a shielded aircraft once and pushes nearby ships radially', () => {
  const { w, v, pilot, target, craft, events, fly } = setup('raptor');
  fly();
  target.mode = 'hover';
  Kit.toggleShield(target.shield);
  const neighbor = v.crafts.find(c => c !== craft && c !== target && c.pad.model === target.pad.model);
  Object.assign(neighbor, { mode: 'hover', x: target.x + 12, y: target.y, z: target.z - 10 });
  assert.ok(w.special(pilot, ahead, 1000));
  for (let i = 0; i < 40; i++) w.tick(1 / 30);
  assert.equal(target.health, target.frame.hp);
  assert.equal(target.shield.hits, 1);
  const impulses = events.filter(([name]) => name === 'thopterImpulse').map(([, data]) => data);
  assert.equal(impulses.length, 2);
  const direct = impulses.find(k => k.id === target.id).impulse;
  const splash = impulses.find(k => k.id === neighbor.id).impulse;
  assert.ok(direct.z > 2 && direct.z < 4 && direct.y > 0);
  assert.ok(splash.x > 0 && splash.x > direct.z);
  assert.equal(target.kick.vz, direct.z);
  assert.equal(craft.kick, null);
  v.reset([pilot]);
  assert.equal(target.kick, null);
});

test('missile displacement scales with loaded mass, is frame independent and settles on the skids', () => {
  function hit(model, fps, load = {}) {
    const c = { armed: model !== 'lighter', pad: { model }, frame: Kit.frames[model], yaw: 0,
      mode: 'hover', ...Kit.supplies(model), ...load };
    const target = { hull: c, x: 0, y: 0, z: 0 };
    const p = { x: -5, y: 0, z: 0, d: { x: 1, y: 0, z: 0 } };
    Kit.addKick(c, Kit.missileImpulse(p, target, target, Kit.weapons.missile.hull));
    let displacement = 0, bank = 0, rebound = 0;
    for (let i = 0; i < 3 * fps; i++) {
      const q = Kit.stepKick(c, 1 / fps);
      if (!q) break;
      displacement += q.dx;
      bank = Math.min(bank, q.bank);
      rebound = Math.max(rebound, q.bank);
    }
    assert.equal(c.kick, null);
    assert.ok(bank < 0 && rebound > 0);
    return displacement;
  }
  const solo = hit('dragonfly-solo', 30);
  assert.ok(solo > 20 && solo < 25);
  assert.ok(Math.abs(solo - hit('dragonfly-solo', 144)) < 1e-6);
  const medium = hit('dragonfly', 60);
  const heavy = hit('raptor', 60, { weapon: 'cargo', cargo: 30, payload: 0 });
  assert.ok(solo > medium && medium > heavy && heavy > hit('lighter', 60));
  assert.ok(heavy < hit('raptor', 60, { weapon: 'cargo', cargo: 0, payload: 0 }));
  assert.equal(hit('dragonfly', 60, { mode: 'landed' }), 0);
});

test('hand weapons distinguish flesh, armor and a partially charged vehicle shield', () => {
  const { craft, v } = setup();
  const round = { kind: 'rifle', owner: 'walker' };
  const infantry = { id: 'infantry' }, aircraft = { id: craft.id, hull: craft };
  assert.equal(Kit.damage(round, infantry, infantry), 45);
  assert.equal(Kit.damage(round, aircraft, aircraft), 8);
  for (const active of [false, true]) {
    craft.shield.active = active;
    for (const kind of ['knife', 'maula']) v.damage(craft, 25, 'walker', kind);
    assert.equal(craft.health, craft.frame.hp);
    assert.equal(craft.shield.charge, 1);
  }
  assert.equal(Kit.shieldHit(craft, 0, 'rifle').damage, 0);
  assert.equal(craft.shield.hits, 0);
  v.damage(craft, Kit.rifle.hull, 'walker', 'rifle');
  assert.equal(craft.shield.charge, 1);
  craft.shield.charge = .001;
  for (const kind of ['rifle', 'lance', 'hammer', 'missile', 'mine', 'cannon', 'raptorGuns', 'patrol']) {
    for (let i = 0; i < 32; i++) v.damage(craft, 120, 'walker', kind);
    assert.equal(craft.shield.active, true);
    assert.equal(craft.shield.charge, .001);
    assert.equal(craft.health, craft.frame.hp);
  }
  assert.equal(craft.shield.hits, 257);
  Kit.toggleShield(craft.shield);
  v.damage(craft, Kit.rifle.hull, 'walker', 'rifle');
  assert.equal(craft.health, craft.frame.hp - 8);
});

test('server chooses the faction launcher and enforces ammo, origin, and reload time', () => {
  for (const [team, kind, capacity] of [['fremen', 'lance', 4], ['harkonnen', 'hammer', 3]]) {
    const { w, pilot, target, players, fly, events } = setup();
    fly();
    const walker = { id: 'walker', team, health: 100, equipped: 'rifle', x: pilot.x, y: pilot.y, z: pilot.z + 25 };
    require('../server/game-rules').reset(walker);
    players.set(walker.id, walker);
    assert.equal(walker.rockets, capacity);
    assert.ok(!w.fireRocket(walker, ahead));
    walker.equipped = 'launcher';
    for (const bad of [null, {}, { ...ahead, x: Infinity }, { ...ahead, z: .5 }]) assert.ok(!w.fireRocket(walker, bad));
    assert.ok(!w.fireRocket({ ...walker, vehicle: 'pilot' }, ahead));
    assert.ok(!w.fireRocket({ ...walker, health: 0 }, ahead));
    target.shield.active = true;
    target.mode = 'hover';
    assert.ok(w.fireRocket(walker, ahead, 1000));
    const shot = w.snapshot()[0];
    assert.equal(shot.kind, kind);
    assert.equal(shot.lock, kind === 'hammer' ? target.id : undefined);
    assert.equal(shot.owner, walker.id);
    assert.equal(shot.y, walker.y + 3.3);
    assert.equal(walker.rockets, capacity - 1);
    assert.ok(!w.fireRocket(walker, ahead, 1100));
    for (let i = 0; i < 30; i++) w.tick(.05);
    assert.equal(target.shield.hits, 1);
    assert.equal(target.health, target.frame.hp);
    assert.equal(target.shield.charge, 1);
    assert.ok(target.kick.vz > 0);
    assert.equal(events.filter(([type]) => type === 'thopterImpulse').length, 1);
    assert.equal(w.snapshot().length, 0);
    for (let i = 1; i <= capacity; i++) assert.equal(w.fireRocket(walker, ahead, 1000 + i * 3000), i < capacity);
    assert.equal(walker.rockets, 0);
    assert.equal(Kit.choices.includes(kind), false);
  }
});

test('a craft on fire flies poorly and burns down, sparing a pilot who has got out', () => {
  let destroyed = null;
  const { v, craft, pilot } = setup('dragonfly', { onDestroyed: event => { destroyed = event; } });
  const clean = Kit.performance(craft);
  craft.health = craft.frame.hp * Tuning.raptorFireBelow;
  assert.equal(Kit.onFire(craft), false, 'not yet at the threshold');
  assert.equal(Kit.fireDamage(craft, 1), 0);
  craft.health -= 1;
  assert.equal(Kit.onFire(craft), true);
  const hurt = Kit.performance(craft);
  assert.ok(Math.abs(hurt.cruise / clean.cruise - Tuning.raptorFireSpeed) < 1e-9);
  assert.ok(Math.abs(hurt.boost / clean.boost - Tuning.raptorFireSpeed) < 1e-9);
  assert.ok(Math.abs(hurt.response / clean.response - Tuning.raptorFireResponse) < 1e-9);
  // A raised shield does not put the fire out.
  craft.shield.active = true;
  const before = craft.health;
  v.stepFire(1);
  assert.ok(Math.abs(before - craft.health - Tuning.raptorFireDamage * craft.frame.hp) < 1e-9);
  // The pilot is aboard when it burns through: they go with it.
  for (let i = 0; i < 40 && !craft.down; i++) v.stepFire(1);
  assert.equal(craft.down.cause, 'fire');
  assert.equal(destroyed.pilotId, pilot.id);
  // A burning craft with nobody aboard is destroyed and takes no one with it.
  const other = v.crafts.find(c => c !== craft && !c.down);
  other.health = 1;
  v.stepFire(1);
  assert.equal(other.down.cause, 'fire');
  assert.equal(destroyed.pilotId, null);
  // An undamaged craft never catches fire by itself.
  const sound = v.crafts.find(c => !c.down);
  const full = sound.health;
  v.stepFire(60);
  assert.equal(sound.health, full);
});

test('a wreck hurts what stands beside it and a rocket catches its own firer', () => {
  assert.deepEqual(Kit.wreckBlast(0), { foot: Tuning.wreckBlastFoot, hull: Tuning.wreckBlastHull });
  assert.deepEqual(Kit.wreckBlast(Tuning.wreckBlastInner), Kit.wreckBlast(0));
  const mid = Kit.wreckBlast((Tuning.wreckBlastInner + Tuning.wreckBlastRadius) / 2);
  assert.ok(mid.foot > 0 && mid.foot < Tuning.wreckBlastFoot);
  assert.deepEqual(Kit.wreckBlast(Tuning.wreckBlastRadius), { foot: 0, hull: 0 });
  assert.equal(Kit.wreckBlasts('missile'), true);
  assert.equal(Kit.wreckBlasts('fire'), true);
  assert.equal(Kit.wreckBlasts('atomic_holtzman'), false);
  // The firer is never struck by the round itself, but stands in the blast like anyone else.
  const firer = { id: 'me', x: 0, y: 0, z: 0 };
  const rocket = { kind: 'lance', owner: 'me', x: 3, y: 0, z: 0 };
  assert.equal(Kit.damage(rocket, firer, firer), 0);
  assert.ok(Kit.damage(rocket, null, firer) > 40);
  assert.equal(Kit.damage({ ...rocket, x: 50 }, null, firer), 0);
  assert.equal(Kit.damage({ kind: 'rifle', owner: 'me', x: 0, y: 0, z: 0 }, null, firer), 0);
});

test('airframe ratings and full-load outfitter predictions use the flight and impact mass', () => {
  const flies = model => ({ armed: true, frame: Kit.frames[model], pad: {model}, mode: 'glide', ...Kit.supplies(model) });
  const heavy = flies('raptor'), light = flies('dragonfly'), solo = flies('dragonfly-solo');
  const r = Kit.performance(heavy), d = Kit.performance(light);
  assert.deepEqual([heavy.frame.hp, light.frame.hp, solo.frame.hp], [180,135,108]);
  assert.ok(r.kg > d.kg && r.response < d.response && r.strafe < d.strafe / 2);
  assert.ok(Kit.performance(solo).strafe > d.strafe);
  const full = Kit.previewLoadout(heavy, 'cargo');
  assert.equal(full.kg, 1750 + 38 + 300);
  assert.equal(full.cargo, 30);
  assert.equal(Kit.previewLoadout(light, 'cargo').cargo, 20);
  assert.equal(Kit.previewLoadout(heavy, 'cargo', true).cargo, 20);
  assert.equal(Kit.previewLoadout(heavy, 'transport').riders, 3);
  assert.equal(Kit.previewLoadout(light, 'transport').riders, 2);
  assert.equal(heavy.weapon, 'missile', 'preview leaves the actual kit alone');
  const c = { ...heavy, weapon: 'cargo', cargo: 30, payload: 0 };
  assert.equal(Kit.performance(c).strafe, full.strafe);
  const target = { x: 2, y: 0, z: 0, hull: c };
  const kick = () => Kit.missileImpulse({x:0,y:0,z:0,d:{x:1,y:0,z:0}}, target, target, 72).x;
  const loaded = kick();
  c.cargo = 0;
  const empty = kick();
  assert.ok(empty > loaded && Kit.performance(c).strafe > full.strafe);
  c.shield = {active:true};
  assert.ok(Math.abs(kick() - empty / 10) < 1e-8);
});

test('the city can fit a package atomically without dropping cargo or allowing remote refits', () => {
  const { v, pilot, craft, move } = setup('raptor');
  assert.equal(v.refit(pilot, 'mine', true), false);
  move('landed', Kit.field);
  assert.ok(v.refit(pilot, 'mine', true));
  assert.deepEqual([craft.weapon, craft.thumper, craft.payload], ['mine',true,5]);
  assert.ok(v.refit(pilot, 'cargo', false));
  craft.cargo = 24;
  assert.equal(v.refit(pilot, 'cargo', true), false);
  assert.equal(v.refit(pilot, 'mine', true), false);
  assert.deepEqual([craft.weapon, craft.thumper, craft.cargo], ['cargo',false,24]);
});

test('only visible engine surfaces on an unshielded aircraft take a lethal shoulder rocket', () => {
  for (const model of ['dragonfly','dragonfly-solo','raptor']) {
    const frame = Kit.frames[model], size = frame.size * Tuning.thopterScale;
    const hull = { frame, health: frame.hp, shield: Kit.newShield() };
    const target = { id:'ship', hull, x:0, y:0, z:0, yaw:0 };
    const [x,y] = frame.engines[1];
    function trace(across, up, from= -30, obstacle, kind='lance') {
      const p = {kind, owner:'me', d:{x:0,y:0,z:-Math.sign(from)}, x:across*size, y:up*size, z:from};
      return Kit.trace(p, 60, [target], () => -100, obstacle);
    }
    const exposed = trace(x,y);
    assert.equal(exposed.hit, target);
    assert.equal(exposed.contact.critical, true);
    assert.equal(exposed.contact.loss, frame.hp);
    assert.equal(trace(x,y,30).contact.critical, false, 'hull or armored pod protects the front');
    assert.equal(trace(0,0).contact.critical, false, 'tail blocks the core');
    assert.equal(trace(x,y,-30,()=>2).hit, null);
    assert.equal(trace(x,y,-30,undefined,'rifle').contact.loss, 8);
    assert.equal(trace(x, y+.45).contact?.critical ?? false, model !== 'raptor');
    assert.equal(trace(1.32,0).hit, null, 'open air beside the hull');
    const blast = { kind:'lance',owner:'me',x:1,y:0,z:0 };
    assert.equal(Kit.damage(blast, target, target, exposed.contact), frame.hp);
    assert.equal(Kit.damage(blast, target, {...target}, exposed.contact), 65, 'splash has no critical multiplier');
    hull.shield.active = true;
    const field = trace(x,y).contact;
    assert.deepEqual([field.zone,field.loss,field.critical], ['Shield',0,false]);
  }
});

test('both server launchers follow the accepted ray to a rotated engine and ignore invented impact details', () => {
  for (const model of ['dragonfly','dragonfly-solo','raptor']) {
    for (const team of ['fremen','harkonnen']) {
      const { v, w, players, events, fly } = setup(model === 'raptor' ? 'dragonfly' : 'raptor');
      fly();
      const t = v.crafts.find(c => c.pad.model === model);
      Object.assign(t, {x: -275, y: 160, z: -307, yaw: Math.PI / 2, mode:'hover'});
      const [x, y] = t.frame.engines[0];
      const scale = Tuning.thopterScale * t.frame.size;
      const shooter = {id:'walker',team,health:100,equipped:'launcher',rockets:3,
        x:t.x-100, y:t.y+Tuning.raptorSkidOffset*t.frame.size+y*scale-3.3, z:t.z-x*scale};
      players.set(shooter.id, shooter);
      const shoot = now => {
        assert.ok(w.fireRocket(shooter,{x:1,y:0,z:0,zone:'Engine bay',critical:true},now));
        for (let i=0; i<60; i++) w.tick(1/60);
        return events.filter(([type]) => type === 'thopterImpact').at(-1)[1].contact;
      };
      t.shield.active = true;
      assert.equal(shoot(1000).shielded, true);
      assert.equal(t.health, t.frame.hp);
      t.shield.active = false;
      const saved = shooter.z;
      shooter.z = t.z;
      assert.equal(shoot(4000).critical, false);
      assert.equal(t.health, t.frame.hp - Kit.launcher(team).hull);
      shooter.z = saved;
      t.health = t.frame.hp;
      assert.equal(shoot(7000).critical, true);
      assert.ok(t.down && !t.health);
    }
  }
});
