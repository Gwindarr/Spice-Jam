const test = require('node:test');
const assert = require('node:assert/strict');
const World = require('../shared/world');
const Tuning = require('../shared/tuning');
const Rules = require('../server/game-rules');
const Kit = require('../shared/thopter-kit');
const { raptorMaxElevation } = require('../shared/tuning');
const terrain = World.createTerrain(0xabcdef);
const BASE = World.CONFIG.playerStart, EDGE = World.CONFIG.worldSize / 2 - 70;
function player(id = 'a', x = BASE.x, z = BASE.z) {
  const p = { id, x, z, y: World.groundHeight(terrain, x, z), rotY: 0, health: 100, equipped: 'knife' };
  Rules.reset(p, 1000);
  return p;
}

test('moving sand can carry someone inward but cannot accelerate an escape', () => {
  const p = player('runner', -840, -1100);
  const flow = { target: { x: -890, z: -1100 }, speed: 24 };
  const move = (dx, dz, sand) => Rules.move({ ...p, moveBudget: 0 },
    { ...p, x: p.x + dx, z: p.z + dz }, terrain, 1100, 0, [], sand);
  assert.equal(move(-4, 0, null), false);
  assert.equal(move(-4, 0, flow), true);
  assert.equal(move(4, 0, flow), false);
  assert.equal(move(0, 4, flow), false);
  assert.equal(move(-8, 0, flow), false);
});

test('map generation gives distinct, reachable sand patches across seeds', () => {
  for (const seed of [0, 1, 0xabcdef, 0xffffff, 0x758d98]) {
    const t = World.createTerrain(seed), nodes = World.initialNodes(seed, t);
    assert.equal(nodes.length, World.CONFIG.spiceNodeCount);
    assert.deepEqual(nodes, World.initialNodes(seed));
    for (const node of nodes) {
      assert.ok(Math.abs(node.x) <= EDGE && Math.abs(node.z) <= EDGE);
      assert.ok(t.rockPatches.every(p => Math.hypot(p.x-node.x,p.z-node.z) >= p.radius + 46));
    }
    assert.ok(Math.hypot(nodes[0].x-BASE.x, nodes[0].z-BASE.z) <= 116.01);
    const random = World.mulberry32(seed);
    assert.notEqual(random(), random(), 'RNG must advance between draws');
  }
});

test('walkers cross the old map edge and stay inside the new 12 km square', () => {
  for (const axis of ['x', 'z']) for (const sign of [-1, 1]) {
    const at = d => axis === 'x' ? player('walker', d * sign, 0) : player('walker', 0, d * sign);
    for (const d of [4001, 5500, 5990]) {
      const p = at(d);
      assert.ok(Rules.move(p, { ...p }, terrain, 1100));
    }
    const p = at(5990);
    assert.equal(Rules.move(p, { ...p, [axis]: 5991 * sign }, terrain, 1100), false);
  }
});

test('height limit allows climbing rock formations and lift belts but not flying over open sand', () => {
  const patch = terrain.rockPatches[2];
  const at = (team, x, z, up) => {
    const p = player(); p.team = team; p.x = x; p.z = z; p.y = World.groundHeight(terrain, x, z);
    return Rules.move(p, { ...p, y: p.y + up, harvestActive: false }, terrain, 1100);
  };
  let open = null;
  for (let x = -1900; x < 1900 && !open; x += 40) {
    if (terrain.rockPatches.every(r => Math.hypot(x - r.x, 300 - r.z) > r.radius + 200)) open = { x, z: 300 };
  }
  assert.ok(open, 'need a spot far from every rock patch');
  assert.equal(at('fremen', patch.x, patch.z, 150), true, 'on a formation');
  assert.equal(at('fremen', patch.x, patch.z, 300), false, 'above any formation');
  assert.equal(at('fremen', open.x, open.z, 20), true, 'a jump over sand');
  assert.equal(at('fremen', open.x, open.z, 60), false, 'no belt over sand');
  assert.equal(at('harkonnen', open.x, open.z, 60), true, 'belt over sand');
  assert.equal(at('harkonnen', open.x, open.z, 120), false, 'past belt range');
});

test('a verified Raptor roof can lift a walker and release them into a bounded jump', () => {
  const p = player('walker', 0, 0);
  const start = p.y;
  const pilot = { id: 'fremen', x: p.x, z: p.z, y: start, yaw: Math.PI, occupant: 'another' };
  const roof = { id: pilot.id, x: 0, y: 2.5, z: 0 };
  const move = (y, time, raptorSupport, craft = pilot) =>
    Rules.move(p, { ...p, y, raptorSupport }, terrain, time, 0, [craft]);
  pilot.y = start + 300;
  assert.equal(move(pilot.y + 6, 1100, roof), false, 'cannot teleport onto a flyover');
  for (let i = 0; i <= 300; i++) {
    pilot.y = start + i;
    assert.ok(move(pilot.y + 6, 1200 + 50 * i, { ...roof, extra: 1 }));
    p.y = pilot.y + 6;
  }
  assert.deepEqual(p.raptorSupport, roof);
  assert.ok(!p.vehicle && !p.lifting);
  assert.ok(move(p.y + 2, 16250), 'jump from a rising deck');
  assert.equal(p.raptorSupport, null);
  assert.ok(move(p.y + 18, 17100), 'jump apex');
  assert.ok(move(p.y - 75, 18800), 'fall');
  for (const invalid of [null, { ...roof, id: 'wrong' }, { ...roof, x: 20 }, { ...roof, y: NaN }]) {
    assert.equal(move(p.y, 19400, invalid), false, 'no permanent hovering');
  }
  for (const invalid of [{ down: true }, { occupant: null }, { occupant: p.id }, { x: p.x + 30 }]) {
    assert.equal(move(p.y, 19400, roof, { ...pilot, ...invalid }), false, 'invalid aircraft');
  }
  assert.ok(move(start, 20000));
  assert.equal(p.raptorDeparture, null);
});

test('a Guild Lighter carries a walker across its wider hull, and a Raptor does not', () => {
  const p = player('walker', 0, 0);
  const craft = model => ({ id: 'c', x: p.x, z: p.z + 14, y: p.y - 6, yaw: 0, occupant: 'another', pad: { model } });
  const stern = { id: 'c', x: 0, y: 2, z: -14 };
  const stand = model => Rules.move(p, { ...p, raptorSupport: stern }, terrain, 5000, 0, [craft(model)]) && p.raptorSupport;
  assert.deepEqual(stand('lighter'), stern);
  assert.equal(stand('raptor'), null);
});

test('the Shield Wall allows a jump over a drop but no hovering on foot', () => {
  const x0 = -412, z = -3080;
  const p = player('a', x0, z);
  const y0 = p.y;
  let over = false;
  for (let tick = 1; tick <= 60; tick++) {
    const t = tick * 0.05;
    const x = x0 + t * 27;
    const ground = World.groundHeight(terrain, x, z);
    const y = Math.max(ground, y0 + 21 * t - 25 * t * t - 12.5 * Math.max(0, t - 0.42) ** 2);
    const now = 1000 + tick * 50;
    assert.ok(Rules.move(p, { ...p, x, y }, terrain, now));
    p.x = x;
    p.y = y;
    if (!over && y - ground > 28) {
      over = true;
      assert.equal(Rules.move({ ...p }, { ...p, y: y + 20 }, terrain, now + 50), false);
      assert.equal(Rules.move({ ...p }, p, terrain, now + 1500), false);
    }
    if (y === ground) break;
  }
  assert.ok(over);
  assert.equal(p.cliffDescent, null);
});

test('a Raptor can cross the Shield Wall level and cannot climb above its ceiling over the crest', () => {
  const p = player('a', -2844, -2850);
  p.vehicle = 'raptor';
  p.y = raptorMaxElevation;
  let peak = 0;
  for (let tick = 1; tick <= 320; tick++) {
    const z = p.z + 4;
    const ground = World.groundHeight(terrain, p.x, z);
    peak = Math.max(peak, ground);
    assert.ok(p.y - ground > 60);
    const now = 1000 + tick * 50;
    assert.ok(Rules.move(p, { ...p, z }, terrain, now));
    assert.equal(Rules.move({ ...p }, { ...p, z, y: p.y + 1 }, terrain, now), false);
    p.z = z;
  }
  assert.ok(peak > 330);
  assert.equal(p.cliffDescent, null);
});

test('fall damage spares short drops, scales with speed, and sand cushions it', () => {
  assert.equal(Rules.fallDamage(26), 0, 'a normal jump');
  assert.equal(Rules.fallDamage(42), 0);
  assert.ok(Rules.fallDamage(70) > 40 && Rules.fallDamage(70) < 55);
  assert.equal(Rules.fallDamage(150), 100);
  assert.ok(Rules.fallDamage(70, true) < Rules.fallDamage(70));
  assert.equal(Rules.fallDamage(NaN), 0);
  assert.equal(Rules.fallDamage('fast'), 0);
});

test('a Harkonnen high over open sand is counted as lifting and makes noise', () => {
  let x = null;
  for (let c = -1900; c < 1900 && x === null; c += 40) {
    if (terrain.rockPatches.every(r => Math.hypot(c - r.x, 300 - r.z) > r.radius + 200)) x = c;
  }
  const p = player(); p.team = 'harkonnen'; p.x = x; p.z = 300; p.y = World.groundHeight(terrain, x, 300);
  p.surfaceType = 'sand';
  const quiet = Rules.noiseFloor(p, 0.05).noise;
  assert.equal(Rules.move(p, { ...p, y: p.y + 40, harvestActive: false }, terrain, 1100), true);
  assert.equal(p.lifting, true);
  assert.ok(Rules.noiseFloor(p, 0.05).noise > quiet + 0.5);
});

test('movement accepts running but rejects teleporting, nonfinite input, and packet-rate speedups', () => {
  const p = player();
  const input = { ...p, x: p.x+2, y: p.y, harvestActive: false };
  assert.equal(Rules.move(p, input, terrain, 1100), true);
  p.x = input.x;
  assert.equal(Rules.move(p, { ...input, x: 600 }, terrain, 1100), false);
  assert.equal(Rules.move(p, { ...input, x: Infinity }, terrain, 1100), false);
  assert.equal(Rules.move(p, null, terrain, 1100), false);
  let accepted = 0;
  for (let i=0;i<100;i++) {
    const next = {...input, x:p.x+1};
    if (Rules.move(p,next,terrain,1100)) { p.x=next.x; accepted++; }
  }
  assert.ok(accepted < 5);
  p.health = 0;
  assert.equal(Rules.move(p, input, terrain, 2000), false);
});

test('combat rejects invented types, long-range knives, dead attackers, and cooldown bypasses', () => {
  const a = player(), b = player('b',BASE.x,BASE.z+4);
  assert.equal(Rules.hit(a,b,'generic',terrain,2000),0);
  assert.equal(Rules.hit(a,player('far',200,200),'knife',terrain,2000),0);
  assert.equal(Rules.hit(a,b,'knife',terrain,2000),25);
  assert.equal(Rules.hit(a,b,'knife',terrain,2001),0);
  a.health=0;
  assert.equal(Rules.hit(a,b,'knife',terrain,3000),0);
});

test('server accepts knife and dart fire at the timing boundaries', () => {
  const a = player(), b = player('b', BASE.x, BASE.z + 4);
  assert.equal(Rules.hit(a, b, 'knife', terrain, 1000), Tuning.knifeDamage);
  assert.equal(Rules.hit(a, b, 'knife', terrain, 1459), 0);
  assert.equal(Rules.hit(a, b, 'knife', terrain, 1460), Tuning.knifeDamage);

  a.equipped = 'maula';
  const shot = { direction: { x: 0, y: 0, z: 1 } };
  assert.ok(Rules.fireDart(a, shot, 2000));
  assert.equal(Rules.fireDart(a, shot, 3999), false);
  assert.ok(Rules.fireDart(a, shot, 4000));
  assert.equal(a.darts, Tuning.maulaMaxDarts - 2);
});

test('dart hit reports must satisfy both flight distance and report age', () => {
  function damage(distance, age) {
    const a = player(), b = player('b', BASE.x, BASE.z + distance);
    a.equipped = 'maula';
    // Keep terrain clear and center the target on the ballistic path.
    a.y = 200;
    b.y = a.y + 3.3 - 2.56 - Tuning.maulaProjectileGravity / 2 * (distance / Tuning.maulaProjectileSpeed) ** 2;
    assert.ok(Rules.fireDart(a, { direction: { x: 0, y: 0, z: 1 } }, 2000));
    return Rules.hit(a, b, 'maula', terrain, 2000 + age);
  }
  assert.equal(damage(90, 2000), Tuning.maulaImpactDamage);
  assert.equal(damage(91, 2000), 0);
  assert.equal(damage(90, 2001), 0);
});

test('lasgun range includes the server allowance', () => {
  const a = player(), b = player('b', BASE.x, BASE.z + 505);
  a.equipped = 'lasgun';
  a.y = b.y = 200;
  assert.ok(Rules.hit(a, b, 'lasgun', terrain, 2000) > 0);
  b.z += 1;
  assert.equal(Rules.hit(a, b, 'lasgun', terrain, 2100), 0);
});

test('each valid knife strike rolls once and leaves even a low shield untouched', () => {
  const a = player(), b = player('b', BASE.x, BASE.z + 4);
  assert.equal(Rules.shield(b, true, 2000), true);
  const noRoll = () => assert.fail('unexpected penetration roll');
  let now = 2000;
  for (const charge of [1, .03]) {
    b.shieldCharge = charge;
    for (const roll of [1 / 3, 0, .99, .33]) {
      const before = { ...b };
      let calls = 0;
      const amount = Rules.hit(a, b, 'knife', terrain, now, () => { calls++; return roll; });
      assert.equal(amount, roll < 1 / 3 ? 15 : 0);
      assert.equal(calls, 1);
      assert.deepEqual(b, before);
      assert.equal(Rules.hit(a, b, 'knife', terrain, now + 1, noRoll), 0, 'a block consumes cooldown too');
      now += 500;
    }
  }
  b.shieldActive = false;
  assert.equal(Rules.hit(a, b, 'knife', terrain, now, noRoll), 25);
});

test('turning during a player knife fight never changes damage', () => {
  const a = player(), b = player('b', BASE.x, BASE.z + 4);
  for (const [i, yaw] of [0, Math.PI / 2, Math.PI, 0].entries()) {
    b.rotY = yaw;
    assert.equal(Rules.hit(a, b, 'knife', terrain, 2000 + i * 500), 25);
  }
  assert.equal(Rules.hit(a, b, 'backstab', terrain, 4000), 0);
});

test('maula hits require a fired dart, plausible travel, aim, ammo, and one use per projectile', () => {
  const a=player(),b=player('b',BASE.x,BASE.z+8);a.equipped='maula';
  assert.equal(Rules.hit(a,b,'maula',terrain,2000),0);
  const direction={x:0,y:0,z:1};
  assert.equal(Rules.fireDart(a,{direction},2000),true);
  assert.equal(Rules.fireDart(a,{direction},2100),false);
  assert.equal(Rules.hit(a,b,'maula',terrain,2300),20);
  assert.equal(Rules.hit(a,b,'maula',terrain,2400),0);
  a.darts=0;
  assert.equal(Rules.fireDart(a,{direction},6000),false);
});

test('laser damage is limited by server time, range, facing and available charge', () => {
  const a=player(),b=player('b',BASE.x,BASE.z+8);a.equipped='lasgun';
  assert.equal(Rules.hit(a,b,'lasgun',terrain,2000),9);
  assert.equal(Rules.hit(a,b,'lasgun',terrain,2000),0);
  assert.ok(Rules.hit(a,b,'lasgun',terrain,2050)<=4.5);
  a.laserCharge=0;
  assert.equal(Rules.hit(a,b,'lasgun',terrain,2051),0);
});

test('the shield battery drains while up, cannot be held forever, and recharges', () => {
  const p = player();
  assert.equal(Rules.shield(p, true, 1000), true);
  let now = 1000;
  while (Rules.shield(p, true, now += 50) && now < 60000);
  assert.ok(now > 1000 + 6000 && now < 1000 + 9000, `shield lasted ${now - 1000}ms`);
  assert.equal(Rules.shield(p, true, now += 50), false, 'empty battery cannot re-engage');
  Rules.shield(p, false, now += 3000);
  assert.equal(Rules.shield(p, true, now += 50), true, 'recharged past the activation threshold');
});

test('a client reporting silence is still heard when harvesting, shielded or running on sand', () => {
  const quiet = player(); quiet.surfaceType = 'sand';
  assert.equal(Rules.noiseFloor(quiet, 0.05).noise, 0);
  const busy = player(); busy.surfaceType = 'sand'; busy.harvest = { id: 1 }; busy.shieldActive = true;
  let sign = 0; for (let i = 0; i < 100; i++) sign = Rules.noiseFloor(busy, 0.05).sign;
  assert.ok(sign > 0.32, `sign ${sign} reaches the worm's attack threshold`);
  const runner = player(); runner.surfaceType = 'sand'; runner.vx = 26;
  assert.ok(Rules.noiseFloor(runner, 0.05).noise > 0.5);
  const sheltered = player(); sheltered.surfaceType = 'rock'; sheltered.serverSign = 0.8;
  assert.ok(Rules.noiseFloor(sheltered, 1).sign < 0.8, 'rock bleeds sign');
});

test('flight limits need a server-side boarding; claiming a vehicle in the move does nothing', () => {
  let open = null;
  for (let x = -1900; x < 1900 && !open; x += 40) {
    if (terrain.rockPatches.every(r => Math.hypot(x - r.x, 300 - r.z) > r.radius + 200)) open = { x, z: 300 };
  }
  const at = (extra, dx, up, payload = {}, now = 1100) => {
    const p = { ...player('a', open.x, open.z), team: 'fremen', ...extra };
    return Rules.move(p, { x: p.x + dx, z: p.z, y: World.groundHeight(terrain, p.x + dx, p.z) + up, rotY: 0, equipped: 'knife', ...payload }, terrain, now);
  };
  const spoof = { vehicle: 'raptor', vehicleMode: 'jet' };
  assert.equal(at({}, 0, 60, spoof), false, 'on foot: no height from a claimed vehicle');
  assert.equal(at({}, 10, 0, spoof), false, 'on foot: no speed from a claimed vehicle');
  const aboard = { vehicle: 'raptor' };
  assert.equal(at(aboard, 9, 60), true, 'aboard: faster and higher');
  const limit = raptorMaxElevation - World.groundHeight(terrain, open.x, open.z);
  assert.equal(at(aboard, 0, limit), true);
  assert.equal(at(aboard, 0, limit + 1), false, 'aboard: still a ceiling');
  assert.equal(at(aboard, 40, 0), false, 'aboard: still a speed limit');
  assert.equal(at(aboard, 200, 0, {}, 2000), false, 'aboard: no teleporting');
});

test('only the light Dragonfly can sustain its 118 m/s boost on the server', () => {
  const { createVehicles } = require('../server/vehicles');
  const v = createVehicles({ terrain, broadcast() {} });
  for (const model of ['dragonfly-solo', 'dragonfly', 'raptor']) {
    const pad = World.RAPTOR_PADS.find(p => p.model === model);
    const p = player(model, pad.x, pad.z);
    assert.equal(v.board(p, pad.id), null);
    p.moveBudget = 0;
    const atSpeed = { x: pad.x, y: p.y + 35, z: pad.z - 11.8, rotY: pad.yaw, equipped: 'knife', vehicleMode: 'jet' };
    assert.equal(Rules.move(p, atSpeed, terrain, 1100, 0, v.crafts), model === 'dragonfly-solo');
    p.moveBudget = 0;
    assert.equal(Rules.move(p, { ...atSpeed, z: pad.z - 15 }, terrain, 1200, 0, v.crafts), false);
  }
});

test('craft: boarding rules, exit only where a player could stand, and it stays where it is left', () => {
  const { createVehicles } = require('../server/vehicles');
  const v = createVehicles({ terrain, broadcast() {} });
  const pad = World.RAPTOR_PADS[0];
  const pilot = { ...player('p', pad.x + 3, pad.z), team: 'fremen' };
  const other = { ...player('q', pad.x - 3, pad.z), team: 'fremen' };
  assert.equal(World.RAPTOR_PADS.length, 8);
  assert.equal(World.RAPTOR_PADS.filter(p => p.model === 'lighter').length, 2);
  assert.equal(World.RAPTOR_PADS.filter(p => p.model === 'raptor').length, 2);
  assert.equal(World.RAPTOR_PADS.filter(p => p.model === 'dragonfly').length, 2);
  assert.equal(World.RAPTOR_PADS.filter(p => p.model === 'dragonfly-solo').length, 2);
  assert.equal(v.board({ ...pilot, x: pad.x + 40 }, 'fremen'), 'far');
  assert.equal(createVehicles({ terrain, broadcast() {} }).board({ ...pilot, spiceCarry: 2 }, 'fremen'), null, 'spice can be flown');
  assert.equal(v.board({ ...pilot, health: 0 }, 'fremen'), 'dead');
  assert.equal(v.board(pilot, 'fremen'), null);
  assert.equal(pilot.vehicle, 'raptor');
  assert.equal(v.board(other, 'fremen'), 'taken');
  assert.equal(v.board(pilot, 'harkonnen'), 'dead', 'cannot board a second craft');

  // Fly out over open sand, high up: no stepping out there.
  let open = null;
  for (let x = -1900; x < 1900 && !open; x += 40) {
    if (terrain.rockPatches.every(r => Math.hypot(x - r.x, 300 - r.z) > r.radius + 200)) open = { x, z: 300 };
  }
  const ground = World.groundHeight(terrain, open.x, open.z);
  Object.assign(pilot, { x: open.x, z: open.z, y: ground + require('../shared/tuning').raptorWormReach + 30 });
  assert.equal(v.onMove(pilot, { vehicleMode: 'glide' }), true, 'airborne');
  assert.equal(pilot.flying, true);
  assert.ok(Rules.noiseFloor({ ...pilot, surfaceType: 'air' }, 0.05).noise > Rules.noiseFloor({ ...pilot, flying: false, surfaceType: 'air' }, 0.05).noise + 0.3, 'wings are loud');
  assert.equal(v.exit(pilot), false, 'no exit in mid-air');
  assert.equal(pilot.vehicle, 'raptor', 'a refused exit leaves the pilot aboard');
  Object.assign(pilot, { y: ground });
  assert.equal(v.onMove(pilot, { vehicleMode: 'landed' }), false);
  assert.equal(v.exit(pilot), true);
  assert.equal(pilot.vehicle, null);
  const parked = v.state().find(c => c.id === 'fremen');
  assert.deepEqual([parked.x, parked.z, parked.occupant], [open.x, open.z, null], 'craft stays where it landed');

  // Whoever walks out to it can take it.
  const q = { ...other, id: 'q', x: open.x + 3, z: open.z };
  assert.equal(v.board(q, 'fremen'), null);
  v.release(q, { home: true });
  assert.equal(v.state().find(c => c.id === 'fremen').x, pad.x, 'a dead pilot\'s craft goes home');
});

test('craft: weapons, crashes and mid-air collisions destroy it, and it comes back on its pad', () => {
  const { createVehicles } = require('../server/vehicles');
  const Tuning = require('../shared/tuning');
  const destroyed = [], timers = [];
  const v = createVehicles({ terrain, broadcast() {}, onDestroyed: e => destroyed.push(e), later: (fn, ms) => timers.push({ fn, ms }) });
  const [padA, padB] = World.RAPTOR_PADS.filter(p => p.model === 'raptor');
  const craft = v.crafts.find(c => c.id === padA.id);
  const state = () => v.state().find(c => c.id === padA.id);

  // A knife reaches the hull from beside it, but not from far away or while flying.
  const beside = Math.cos(craft.yaw) * (Tuning.raptorHullHalfWidth + 3), besideZ = -Math.sin(craft.yaw) * (Tuning.raptorHullHalfWidth + 3);
  const knifer = { ...player('k', padA.x + beside, padA.z + besideZ), rotY: Math.atan2(-beside, -besideZ) };
  assert.equal(v.strike({ ...knifer, x: padA.x + 60 }, craft, 'knife', 5000), 0, 'out of reach');
  assert.equal(v.strike({ ...knifer, vehicle: 'raptor' }, craft, 'knife', 5000), 0, 'not from a cockpit');
  for (let t = 5000; t < 11000; t += 500) {
    assert.equal(v.strike(knifer, craft, 'knife', t), 0, 'no penetration at point blank');
    assert.equal(Rules.hit(knifer, { ...knifer, id: 'pilot', vehicle: 'raptor' }, 'knife', terrain, t), 0);
  }

  assert.equal(v.damage(craft, 40, 'k', 'knife'), true);
  assert.equal(state().health, Tuning.raptorHealth, 'the blade glances off the armor');
  v.damage(craft, Tuning.maulaImpactDamage, 'k', 'maula');
  assert.equal(state().health, Tuning.raptorHealth, 'poison darts cannot pierce armor');
  v.damage(craft, 40, 'k', 'cannon');
  assert.equal(state().health, Tuning.raptorHealth - 40);
  assert.equal(destroyed.length, 0);

  // Crash damage: nothing below the safe speed, fatal at jet speed.
  assert.equal(Rules.crashDamage(Tuning.raptorCrashSafeSpeed), 0);
  assert.ok(Rules.crashDamage(48) > 0 && Rules.crashDamage(48) < Tuning.raptorHealth / 2);
  assert.ok(Rules.crashDamage(108) >= Tuning.raptorHealth);

  // Shot down with its pilot aboard.
  const pilot = { ...player('p', padA.x + 3, padA.z), team: 'fremen' };
  assert.equal(v.board(pilot, padA.id), null);
  v.damage(craft, Tuning.raptorHealth, 'k', 'lasgun');
  assert.deepEqual([destroyed.length, destroyed[0].pilotId, destroyed[0].attackerId, destroyed[0].cause], [1, 'p', 'k', 'lasgun']);
  assert.deepEqual([state().down, state().occupant, state().health], [true, null, 0]);
  assert.equal(v.board({ ...pilot, vehicle: null }, padA.id), 'down', 'a wreck cannot be boarded');
  assert.equal(v.damage(craft, 10, 'k', 'knife'), false, 'a wreck takes no more damage');
  assert.equal(timers[0].ms, Tuning.raptorRespawnSeconds * 1000);
  timers[0].fn();
  assert.deepEqual([state().down, state().health, state().x, state().z], [false, Tuning.raptorHealth, padA.x, padA.z]);

  // Two craft touching in the air: both are destroyed, each pilot credited to the other.
  const a = { ...player('a', padA.x + 3, padA.z), team: 'fremen' };
  const b = { ...player('b', padB.x + 3, padB.z), team: 'harkonnen' };
  assert.equal(v.board(a, padA.id), null);
  assert.equal(v.board(b, padB.id), null);
  const sky = World.groundHeight(terrain, 0, 0) + Tuning.raptorWormReach + 50;
  Object.assign(a, { x: 0, y: sky, z: 0 });
  assert.equal(v.onMove(a, { vehicleMode: 'glide' }), true);
  Object.assign(b, { x: 40, y: sky, z: 0 });
  v.onMove(b, { vehicleMode: 'glide' });
  assert.equal(destroyed.length, 1, 'passing 40 units apart is safe');
  Object.assign(b, { x: 5, y: sky + 3, z: 0 });
  v.onMove(b, { vehicleMode: 'glide' });
  assert.deepEqual(destroyed.slice(1).map(e => [e.pilotId, e.attackerId, e.cause]).sort(), [['a', 'b', 'ram'], ['b', 'a', 'ram']]);
  assert.deepEqual(v.state().filter(c => c.down).map(c => c.id), [padA.id, padB.id]);

  // A new round puts both back at once, and the old timers then do nothing.
  v.reset([a, b]);
  assert.ok(v.state().every(c => !c.down && c.health === Kit.frames[c.model].hp));
  v.board({ ...player('c', padA.x + 3, padA.z) }, padA.id);
  timers.forEach(t => t.fn());
  assert.equal(state().occupant, 'c', 'a stale timer does not take a craft from its new pilot');

  // A landed craft beside a parked one is fine.
  const w = createVehicles({ terrain, broadcast() {}, onDestroyed: e => destroyed.push(e), later() {} });
  const lander = { ...player('l', padB.x + 3, padB.z) };
  w.board(lander, padB.id);
  Object.assign(lander, { x: padA.x + 6, y: World.groundHeight(terrain, padA.x + 6, padA.z), z: padA.z });
  w.onMove(lander, { vehicleMode: 'landed' });
  assert.ok(w.state().every(c => !c.down));
});

test('craft: the worm swallows a craft on or low over sand, and height is the way out', () => {
  const { createVehicles } = require('../server/vehicles');
  const Tuning = require('../shared/tuning');
  const destroyed = [];
  const v = createVehicles({ terrain, broadcast() {}, onDestroyed: e => destroyed.push(e), later() {} });
  const pad = World.RAPTOR_PADS[0];
  const craft = v.crafts.find(c => c.id === pad.id);
  const sand = () => true, spot = { x: 0, z: 0 }, ground = World.groundHeight(terrain, 0, 0);

  // A pilot within the worm's reach counts as on the sand; above it they are in the air.
  const pilot = { ...player('p', pad.x + 3, pad.z) };
  assert.equal(v.board(pilot, pad.id), null);
  Object.assign(pilot, { x: 0, z: 0, y: ground + Tuning.raptorWormReach - 1 });
  assert.equal(v.onMove(pilot, { vehicleMode: 'hover' }), false, 'low enough to be taken');
  pilot.y = ground + Tuning.raptorWormReach + 1;
  assert.equal(v.onMove(pilot, { vehicleMode: 'hover' }), true, 'high enough to evade');

  // An occupied craft is left to the pilot's own fate; an empty one on the sand is swallowed.
  v.wormStrike(spot, 28, sand);
  assert.equal(destroyed.length, 0);
  pilot.y = ground;
  v.onMove(pilot, { vehicleMode: 'landed' });
  v.release(pilot);
  v.wormStrike({ x: 60, z: 0 }, 28, sand);
  v.wormStrike(spot, 28, () => false);
  assert.equal(destroyed.length, 0, 'out of range, or parked on rock, is safe');
  v.wormStrike(spot, 28, sand);
  assert.deepEqual([destroyed.length, destroyed[0].cause, destroyed[0].pilotId, v.state()[0].down], [1, 'worm', null, true]);

  // A craft on its pad is left alone.
  const other = v.crafts.find(c => c.id !== pad.id);
  v.wormStrike({ x: other.x, z: other.z }, 28, sand);
  assert.equal(destroyed.length, 1);
});

test('worm: a runner is usually lunged at, and a lunge aims ahead of them', () => {
  const Tuning = require('../shared/tuning');
  assert.equal(World.wormAttackStyle(27, 0.1, 0.1, Tuning), 'lunge');
  assert.equal(World.wormAttackStyle(27, 0.9, 0.1, Tuning), 'rise', 'not every attack on a runner is a lunge');
  assert.equal(World.wormAttackStyle(27, 0.9, 0.9, Tuning), 'gulp');
  assert.equal(World.wormAttackStyle(0, 0.1, 0.1, Tuning), 'rise', 'a still target is never lunged at');
  assert.deepEqual(World.wormLeadPoint({ x: 10, z: 0 }, { x: 20, z: 0 }, 1, 45), { x: 30, z: 0 });
  assert.deepEqual(World.wormLeadPoint({ x: 10, z: 0 }, { x: 0, z: -100 }, 1, 45), { x: 10, z: -45 }, 'lead is capped');
});

test('both bank platforms end at the flat edge of the base mesa', () => {
  for (const base of terrain.rockPatches.slice(0, 2)) {
    assert.ok(World.isOnBasePlatform(base.x, base.z - 10));
    assert.ok(World.isOnBasePlatform(base.x + base.plateauRadius, base.z));
    assert.ok(!World.isOnBasePlatform(base.x + base.plateauRadius + 1, base.z));
  }
});

test('a ridden worm turns around without reversing through its own body', () => {
  for (const fps of [20, 60, 144]) {
    const worm = { position: { x: 0, z: 0 }, velocity: { x: 62, z: 0 } };
    for (let i = 0; i < fps * 4; i++) {
      World.stepWormRide(worm, Math.PI / 2, 0, 1 / fps, Tuning);
      assert.ok(Math.hypot(worm.velocity.x, worm.velocity.z) > 60);
    }
    assert.ok(worm.velocity.x < -60 && Math.abs(worm.position.z) > Tuning.wormBodyRadius * 2);
  }
});

test('worm: a rider sets its speed with the throttle', () => {
  const Tuning = require('../shared/tuning');
  const speeds = [-1, 0, 1, 2].map(t => World.wormRideSpeed(t, Tuning));
  assert.equal(speeds[1], Tuning.wormRideSpeed);
  assert.ok(speeds[0] < speeds[1] && speeds[1] < speeds[2] && speeds[2] < speeds[3]);
  assert.equal(World.wormRideSpeed('fast', Tuning), Tuning.wormRideSpeed, 'anything else is steady');
});

test('dragonfly thopter pads: board, fly, exit, and return to pad cleanly alongside Raptor Scouts', () => {
  const { createVehicles } = require('../server/vehicles');
  const v = createVehicles({ terrain, broadcast: () => {} });
  const dfPad = World.RAPTOR_PADS.find(p => p.model === 'dragonfly');
  assert.ok(dfPad, 'a dragonfly pad exists');
  const dfState = v.state().find(c => c.id === dfPad.id);
  assert.equal(dfState.model, 'dragonfly');

  // Verify spacing from the Raptor pad at the same base so the two craft never overlap
  const raptorPad = World.RAPTOR_PADS.find(p => p.model === 'raptor' && p.id === dfPad.id.replace('-dragonfly', ''));
  assert.ok(raptorPad, 'matching raptor pad exists');
  assert.ok(Math.hypot(dfPad.x - raptorPad.x, dfPad.z - raptorPad.z) >= 24, 'pads have safe clearance');

  const pilot = { ...player('df1', dfPad.x + 2, dfPad.z), team: 'fremen' };
  assert.equal(v.board(pilot, dfPad.id), null);
  assert.equal(pilot.vehicle, 'raptor');

  let open = null;
  for (let x = -1900; x < 1900 && !open; x += 40) {
    if (terrain.rockPatches.every(r => Math.hypot(x - r.x, 300 - r.z) > r.radius + 200)) open = { x, z: 300 };
  }
  const ground = World.groundHeight(terrain, open.x, open.z);
  Object.assign(pilot, { x: open.x, z: open.z, y: ground + require('../shared/tuning').raptorWormReach + 10 });
  assert.equal(v.onMove(pilot, { vehicleMode: 'jet' }), true, 'dragonfly airborne in jet mode');
  assert.equal(v.exit(pilot), false, 'cannot exit dragonfly mid-air');

  Object.assign(pilot, { y: ground });
  assert.equal(v.onMove(pilot, { vehicleMode: 'landed' }), false);
  assert.equal(v.exit(pilot), true, 'can exit landed dragonfly');
  assert.equal(pilot.vehicle, null);

});

test('guild lighter pads: orbital ceiling, Heighliner deck exit, on-foot sanctum walk, and Guild Peace', () => {
  const { createVehicles } = require('../server/vehicles');
  let clock = 8000;
  const v = createVehicles({ terrain, broadcast: () => {} });
  const lighterPads = World.RAPTOR_PADS.filter(p => p.model === 'lighter');
  assert.equal(lighterPads.length, 2, 'one Guild Lighter pad per base');

  const pad = lighterPads[0];
  for (const other of World.RAPTOR_PADS) {
    if (other.id === pad.id) continue;
    assert.ok(Math.hypot(pad.x - other.x, pad.z - other.z) >= 24, `safe clearance from ${other.id}`);
  }

  // Atmospheric Raptor remains capped well below orbit
  const rPad = World.RAPTOR_PADS.find(p => p.model === 'raptor');
  const rPilot = { ...player('rp1', rPad.x + 2, rPad.z), team: 'fremen' };
  Rules.reset(rPilot, clock);
  assert.equal(v.board(rPilot, rPad.id), null);
  assert.equal(Rules.move(rPilot, { x: rPad.x + 2, y: 1450, z: rPad.z, rotY: 0, equipped: 'knife', vehicleMode: 'jet' }, terrain, clock + 1000), false, 'raptor cannot reach orbit');

  // Guild Lighter is authorized to climb into low orbit and dock inside the Heighliner
  const pilot = { ...player('gl1', pad.x + 2, pad.z), team: 'fremen' };
  Rules.reset(pilot, clock);
  assert.equal(v.board(pilot, pad.id), null);
  assert.equal(pilot.vehicle, 'lighter');
  assert.equal(Rules.move(pilot, { x: pad.x + 2, y: 1850, z: pad.z, rotY: 0, equipped: 'knife', vehicleMode: 'jet' }, terrain, clock + 1000), true, 'lighter authorized in orbit');
  assert.equal(Rules.move(pilot, { x: pad.x + 2, y: World.HEIGHLINER.orbitalCeiling + 50, z: pad.z, rotY: 0, equipped: 'knife', vehicleMode: 'jet' }, terrain, clock + 2000), false, 'lighter respects orbital ceiling');

  // Land on the Heighliner magnetic docking deck and step out on foot
  const hl = World.HEIGHLINER;
  Object.assign(pilot, { x: hl.x, y: hl.deckY, z: hl.z + 20 });
  assert.equal(v.onMove(pilot, { vehicleMode: 'landed' }), true, 'docked inside Heighliner is out of worm reach');
  assert.equal(v.exit(pilot), true, 'can step out on Heighliner magnetic deck');
  assert.equal(pilot.vehicle, null);

  // Walking on foot along the deck and up to the Navigator Sanctum is accepted by Rules.move
  pilot.lastMoveAt = clock + 2000;
  pilot.moveBudget = 3;
  assert.equal(Rules.move(pilot, { x: hl.x, y: hl.deckY, z: hl.z + 18, rotY: 0, equipped: 'knife' }, terrain, clock + 2500), true, 'can walk on Heighliner deck');
  Object.assign(pilot, { x: hl.navigatorPos.x, y: hl.navigatorPos.y, z: hl.navigatorPos.z + 22 });
  pilot.lastMoveAt = clock + 3000;
  pilot.moveBudget = 3;
  assert.equal(Rules.move(pilot, { x: hl.navigatorPos.x, y: hl.navigatorPos.y, z: hl.navigatorPos.z + 20, rotY: 0, equipped: 'maula' }, terrain, clock + 3500), true, 'can walk in Navigator Sanctum');

  // The bay tunnel through the port flank is deck; solid hull beside it is not
  const bayZ = hl.z + hl.bay.z, inTunnel = hl.x + hl.bay.side * (hl.deckHalfWidth + 80);
  assert.equal(World.heighlinerDeckHeight(inTunnel, bayZ), hl.deckY, 'the bay tunnel has a floor');
  assert.equal(World.heighlinerDeckHeight(inTunnel, bayZ + hl.bay.halfWidth + 5), -Infinity, 'no deck inside the hull wall');
  assert.equal(World.heighlinerDeckHeight(-inTunnel, bayZ), -Infinity, 'no bay in the starboard flank');
  // The flat roof carries walkers; open space beside the hull does not
  assert.equal(World.heighlinerFloor(hl.x + 40, hl.top + 1, hl.z), hl.top, 'the roof is a floor');
  assert.equal(World.isOnHeighlinerDeck(hl.x + hl.halfWidth + 40, hl.deckY, hl.z), false, 'nothing to stand on outside the hull');
  assert.equal(World.isInsideHeighliner(hl.x, hl.deckY + 2, hl.z + 1200), true, 'Guild Peace covers the whole hull');

  // Guild Peace blocks combat inside the Heighliner
  pilot.equipped = 'maula';
  const bystander = { ...player('gl2', hl.x + 2, hl.z + 18), y: hl.deckY, team: 'harkonnen' };
  assert.equal(Rules.fireDart(pilot, { direction: { x: 0, y: 0, z: 1 } }, clock + 4000), false, 'Guild Peace blocks firing darts');
  pilot.equipped = 'knife';
  assert.equal(Rules.hit(pilot, bystander, 'knife', terrain, clock + 4500), 0, 'Guild Peace blocks melee hits');

});

test('raptor guns: only from the air, near the nose, at their rate, until they jam', () => {
  const { v, w, pilot, craft, ground } = airborne();
  const ahead = { x: 0, y: 0, z: 1 };
  assert.equal(w.fire({ ...pilot, id: 'nobody' }, { shot: 1, direction: ahead }, 1000), null, 'not without a craft');
  craft.mode = 'landed';
  assert.equal(w.fire(pilot, { shot: 1, direction: ahead }, 1000), null, 'not on the ground');
  craft.mode = 'glide';
  assert.equal(w.fire(pilot, { shot: 1, direction: { x: 1, y: 0, z: 0 } }, 1000), null, 'not sideways');
  assert.equal(w.fire(pilot, { shot: 1, direction: { x: 0, y: 1, z: 0 } }, 1000), null, 'not straight up');
  assert.equal(w.fire(pilot, { shot: 1, direction: { x: 0, y: 0, z: 3 } }, 1000), null, 'direction must be a unit vector');
  assert.equal(w.fire(pilot, { shot: 'a', direction: ahead }, 1000), null);

  // Asked for far too often, the guns still keep their rate and then overheat.
  let fired = 0, now = 10000;
  for (; now < 11000; now += 10) if (w.fire(pilot, { shot: now, direction: ahead }, now)) fired += 1;
  assert.ok(fired >= Tuning.raptorGunRate && fired <= Tuning.raptorGunRate + 5, `${fired} darts in a second`);
  for (; now < 15000 && !craft.jammed; now += 10) w.fire(pilot, { shot: now, direction: ahead }, now);
  assert.ok(craft.jammed && now < 14500, 'held down, they jam');
  assert.equal(w.fire(pilot, { shot: 1, direction: ahead }, now + 500), null, 'and stay jammed while hot');
  assert.ok(w.fire(pilot, { shot: 2, direction: ahead }, now + 4000), 'until they cool');
  assert.ok(Rules.noiseFloor({ ...pilot, surfaceType: 'sand' }, 0.05, now + 4100).noise > Rules.noiseFloor({ ...pilot, surfaceType: 'sand' }, 0.05, now + 9000).noise, 'firing is loud');
  assert.ok(v && ground !== undefined);
});

test('raptor guns: a hit must match a dart that was fired, and counts once', () => {
  const { v, w, pilot, craft, ground } = airborne();
  const down = Math.atan2(craft.y + Tuning.raptorGunHeight - (ground + 2.6), 150 - Tuning.raptorGunForward);
  const direction = { x: 0, y: -Math.sin(down), z: Math.cos(down) };
  const walker = { ...player('t', craft.x, craft.z + 150), y: ground };
  walker.y = World.groundHeight(terrain, walker.x, walker.z);
  const aim = at => { const y = walker.y + 2.6 - (craft.y + Tuning.raptorGunHeight), z = 150 - Tuning.raptorGunForward, l = Math.hypot(y, z); return w.fire(pilot, { shot: at, direction: { x: 0, y: y / l, z: z / l } }, at); };
  assert.ok(direction && aim(1000));
  assert.equal(w.hitPlayer(pilot, walker, 999, 1700), 0, 'no such dart');
  assert.equal(w.hitPlayer(pilot, walker, 1000, 1050), 0, 'it cannot have arrived yet');
  assert.equal(w.hitPlayer(pilot, { ...walker, x: walker.x + 20 }, 1000, 1700), 0, 'it went wide');
  assert.equal(w.hitPlayer(pilot, { ...walker, vehicle: 'raptor' }, 1000, 1700), 0, 'a pilot is behind their hull');
  assert.equal(w.hitPlayer(pilot, walker, 1000, 1700), Tuning.raptorGunFootDamage);
  assert.equal(w.hitPlayer(pilot, walker, 1000, 1700), 0, 'one hit per dart');
  assert.ok(aim(5000));
  assert.equal(w.hitPlayer(pilot, walker, 5000, 9000), 0, 'too late');

  const other = v.crafts.find(c => c !== craft && !c.occupant);
  Object.assign(other, { x: craft.x, y: craft.y, z: craft.z + 200, yaw: 1, mode: 'glide' });
  assert.ok(w.fire(pilot, { shot: 7, direction: { x: 0, y: 0, z: 1 } }, 12000));
  assert.equal(w.hitCraft(pilot, craft, 7, 12900), 0, 'not its own hull');
  assert.equal(w.hitCraft(pilot, other, 7, 12900), Tuning.raptorGunHullDamage);
  const hits = Math.ceil(Tuning.raptorHealth / Tuning.raptorGunHullDamage);
  assert.equal(hits, 10, 'ten rounds destroy a full Raptor hull');
  assert.equal((hits - 1) / Tuning.raptorGunRate, 1.125);
  const onFoot = 100 / Tuning.raptorGunFootDamage / Tuning.raptorGunRate;
  assert.ok(onFoot > 0.7 && onFoot < 1.3, 'and about a second of hits kills someone on foot');
  assert.ok(hits * Tuning.raptorGunHeat < 1, 'without jamming first');
});

test('the Dragonfly damages other craft with its guns and never takes on a thumper', () => {
  const { v, w, pilot, craft } = airborne('dragonfly');
  const target = v.crafts.find(c => c.pad.model === 'raptor');
  Object.assign(target, { x: craft.x, y: craft.y, z: craft.z + 200 });
  const dart = { shot: 1, direction: { x: 0, y: 0, z: 1 } };
  assert.ok(w.fire(pilot, dart, 1000));
  assert.equal(w.hitCraft(pilot, target, 1, 1600), Tuning.raptorGunHullDamage);
  assert.equal(craft.heat, Tuning.raptorGunHeat);
  assert.equal(w.drop(pilot, craft, 1800).refused, 'empty');

  const home = World.RAPTOR_PADS.find(p => p.id === pilot.team);
  Object.assign(pilot, { x: home.x, z: home.z, y: World.groundHeight(terrain, home.x, home.z) });
  v.onMove(pilot, { vehicleMode: 'landed' });
  assert.equal(w.fire(pilot, dart, 2000), null);
  assert.equal(craft.thumper, false);
  v.reset([pilot]);
  assert.equal(craft.thumper, false);
  assert.equal(target.thumper, false, 'even a fresh Raptor starts with an empty rack');
});

test('the Guild Lighter remains unarmed in flight', () => {
  const { w, pilot, craft } = airborne('lighter');
  assert.equal(w.fire(pilot, { shot: 1, direction: { x: 0, y: 0, z: 1 } }, 1000), null);
  assert.ok(w.drop(pilot, craft, 1000).refused);
});

test('raptor guns: sustained fire into sand builds one noise the worm can follow', () => {
  const { w, pilot, craft } = airborne();
  const spots = [], push = (kind, x, z, baseStrength) => { const s = { kind, x, z, baseStrength }; spots.push(s); return s; };
  const shot = { x: craft.x, y: craft.y, z: craft.z, direction: { x: 0, y: -Math.SQRT1_2, z: Math.SQRT1_2 } };
  assert.equal(w.groundHit(shot).sand, true);
  w.noise(pilot, shot, spots, push);
  const first = spots[0].baseStrength;
  for (let i = 0; i < 40; i += 1) w.noise(pilot, shot, spots, push);
  assert.equal(spots.length, 1);
  assert.ok(first < 0.1 && spots[0].baseStrength > 0.9, 'a dart is quiet, a long burst is not');
  w.noise(pilot, { ...shot, direction: { x: 0, y: 0.5, z: Math.sqrt(0.75) } }, [], () => assert.fail('darts into the sky make no noise'));
});

test('raptor thumper: one per trip, dropped from the air, less exact from higher up', () => {
  const { v, w, pilot, craft, ground } = airborne();
  const mark = { x: craft.x + 60, z: craft.z };
  craft.mode = 'landed';
  assert.equal(w.drop(pilot, mark, 1000).refused, 'landed');
  craft.mode = 'glide';
  assert.equal(w.drop(pilot, mark, 1000).refused, 'empty');
  craft.thumper = true;
  assert.equal(w.drop({ ...pilot, thumperUntil: 5000 }, mark, 1000).refused, 'busy');
  const spread = height => {
    let worst = 0;
    for (let i = 0; i < 200; i += 1) {
      craft.thumper = true; craft.y = ground + height;
      const { to } = w.drop(pilot, mark, 1000);
      worst = Math.max(worst, Math.hypot(to.x - mark.x, to.z - mark.z));
    }
    return worst;
  };
  assert.ok(spread(30) < 7 && spread(250) > 25, 'height costs accuracy');
  assert.equal(craft.thumper, false);
  assert.equal(w.drop(pilot, mark, 1000).refused, 'empty');
  craft.thumper = true; craft.y = ground + 100;
  const far = w.drop(pilot, { x: craft.x + 1500, z: craft.z }, 1000, () => 0);
  assert.ok(far.to.x - craft.x < 350, 'it cannot be thrown across the map');
  assert.ok(far.seconds > 1 && far.seconds < 4);
  craft.thumper = true;
  assert.ok(w.drop(pilot, { ...mark, vy: -40 }, 1000, () => 0).seconds < far.seconds * 0.8, 'a dive throws it down');
  // Neither sand nor the home pad gives the craft another canister.
  Object.assign(pilot, { y: ground });
  v.onMove(pilot, { vehicleMode: 'landed' });
  assert.equal(craft.thumper, false);
  const home = World.RAPTOR_PADS.find(p => p.id === pilot.team);
  Object.assign(pilot, { x: home.x, z: home.z, y: World.groundHeight(terrain, home.x, home.z) });
  v.onMove(pilot, { vehicleMode: 'landed' });
  assert.equal(craft.thumper, false);
  craft.thumper = true;
  const patch = terrain.rockPatches[5];
  Object.assign(pilot, { x: patch.x, z: patch.z, y: World.groundHeight(terrain, patch.x, patch.z) + 40 });
  v.onMove(pilot, { vehicleMode: 'glide' });
  assert.equal(w.drop(pilot, { x: patch.x, z: patch.z }, 1000, () => 0).broken, true, 'rock breaks it');
});

// A pilot gliding 100 units over open sand, facing +Z.
function airborne(model = 'raptor') {
  const { createVehicles } = require('../server/vehicles');
  const { createRaptorWeapons } = require('../server/raptor-weapons');
  const v = createVehicles({ terrain, broadcast() {}, later() {} });
  const surfaceAt = (x, z) => (World.isBedrock(terrain, x, z) || terrain.rockPatches.some(p => Math.hypot(x - p.x, z - p.z) <= p.radius) ? 'rock' : 'sand');
  const w = createRaptorWeapons({ terrain, vehicles: v, surfaceAt });
  const pad = World.RAPTOR_PADS.find(p => p.model === model);
  const pilot = { ...player('p', pad.x + 3, pad.z), team: 'fremen', thumperUntil: 0 };
  assert.equal(v.board(pilot, pad.id), null);
  let open = null;
  for (let x = -1500; x < 1500 && !open; x += 40) {
    if (terrain.rockPatches.every(r => Math.hypot(x - r.x, 300 - r.z) > r.radius + 260)) open = { x, z: 300 };
  }
  const ground = World.groundHeight(terrain, open.x, open.z);
  Object.assign(pilot, { ...open, y: ground + 100, rotY: 0 });
  v.onMove(pilot, { vehicleMode: 'glide' });
  return { v, w, pilot, craft: v.craftOf(pilot), ground };
}

test('only server-confirmed missile travel in the impact direction augments boost', () => {
  const { createVehicles } = require('../server/vehicles');
  function atSpeed(direction, time) {
    const v = createVehicles({ terrain, broadcast() {} });
    const pad = World.RAPTOR_PADS.find(p => p.model === 'dragonfly-solo');
    const p = player('pilot', pad.x, pad.z);
    v.board(p, pad.id);
    const craft = v.craftOf(p);
    craft.mode = 'jet';
    if (direction) Kit.addKick(craft, direction);
    if (time) Kit.stepKick(craft, time);
    p.moveBudget = 0;
    return Rules.move(p, { x: p.x + 16, z: p.z, y: p.y + 40, rotY: Math.PI / 2,
      equipped: 'knife', vehicleMode: 'jet', kick: { vx: 200 } }, terrain, 1100, 0, v.crafts);
  }
  const hit = { x: 60, y: 12, z: 0 };
  assert.equal(atSpeed(hit), true);
  assert.equal(atSpeed({ ...hit, x: -60 }), false);
  assert.equal(atSpeed({ ...hit, x: 0, z: 60 }), false);
  assert.equal(atSpeed(hit, 2), false);
  assert.equal(atSpeed(null), false);
});

test('a Fremen can glide online: forward and down, never straight up, and falls when the wing folds', () => {
  const start = () => {
    const p = player('glider', 200, 200);
    p.team = 'fremen';
    p.y = World.groundHeight(terrain, p.x, p.z) + 150; // as if they had just left a high wall
    return p;
  };
  const step = (p, now, dx, dy, extra = { gliding: true }) => {
    const next = { x: p.x + dx, y: p.y + dy, z: p.z, rotY: 0, equipped: 'knife', ...extra };
    const ok = Rules.move(p, next, terrain, now);
    if (ok) Object.assign(p, { x: next.x, y: next.y, z: next.z });
    return ok;
  };
  let p = start(), now = 1000;
  // Ten seconds of cruise at 35 m/s, sinking 4 m/s, in 100 ms moves.
  for (let i = 0; i < 100; i++) assert.ok(step(p, now += 100, 3.5, -0.4), 'glide step ' + i);
  assert.equal(p.gliding, true);
  // Rising air may lift the wing, but not faster than a ridge can.
  assert.ok(step(p, now += 100, 3.5, 2.5));
  assert.equal(step(p, now += 100, 3.5, 20), false);
  // Folded high up: falling is accepted, hanging in the air is not.
  const folded = p.y;
  for (let i = 1; i <= 30; i++) {
    const t = i / 10;
    const y = folded - 15 * t * t;
    if (y < World.groundHeight(terrain, p.x, p.z)) break;
    assert.ok(step(p, now += 100, 0.5, y - p.y, {}), 'fall step ' + i);
  }
  p = start();
  assert.ok(step(p, 1100, 3.5, -0.4));
  assert.ok(step(p, 1200, 0.5, -0.2, {}));
  assert.equal(step(p, 6000, 0.5, 0, {}), false, 'cannot hover after folding');
  // Without the wing, or as a Harkonnen, the same height is refused.
  assert.equal(step(start(), 1100, 3.5, -0.4, {}), false);
  const harkonnen = start();
  harkonnen.team = 'harkonnen';
  assert.equal(step(harkonnen, 1100, 3.5, -0.4), false);
  // On foot nobody gets the wing's speed.
  const walker = player('walker');
  walker.team = 'fremen';
  assert.equal(step(walker, 1100, 7, 0, {}), false);
});

test('folding the wing low and fast does not leave the server behind', () => {
  const ground = (x, z) => World.groundHeight(terrain, x, z);
  // Cruise, a dive and a tail wind, folded at different heights.
  for (const [speed, foldHeight] of [[35, 15], [55, 15], [55, 27], [59, 5], [45, 20]]) {
    const p = player('fold' + speed + foldHeight, 200, 200);
    p.team = 'fremen';
    p.y = ground(p.x, p.z) + 80;
    let now = 1000;
    // The pilot's own screen keeps going whether or not the server agrees.
    let x = p.x, y = p.y;
    const send = (extra) => {
      const ok = Rules.move(p, { x, y, z: p.z, rotY: 0, equipped: 'knife', ...extra }, terrain, now += 50);
      if (ok) Object.assign(p, { x, y });
      return ok;
    };
    const label = `${speed} m/s folded at ${foldHeight} m`;
    while (y > ground(x + speed * 0.05, p.z) + foldHeight) {
      x += speed * 0.05;
      y -= speed > 40 ? 1.2 : 0.4;
      assert.ok(send({ gliding: true }), label + ': gliding');
    }
    let vy = 0, vx = speed;
    for (let i = 0; i < 80; i++) {
      vy -= 30 * 0.05;
      x += vx * 0.05;
      y = Math.max(ground(x, p.z), y + vy * 0.05);
      if (y === ground(x, p.z)) vx = Math.max(8, vx - 40 * 0.05); // slowing on the sand
      assert.ok(send({}), `${label}: step ${i} after folding`);
    }
    for (let i = 0; i < 40; i++) {
      x += 0.6;
      y = ground(x, p.z);
      assert.ok(send({}), label + ': walking afterwards');
    }
    assert.ok(Math.abs(p.x - x) < 0.01, label + ': the server is where the pilot is');
    // Once on foot for a while, the wing's speed is gone.
    now += 6000;
    let fast = 0;
    for (let i = 0; i < 40; i++) {
      x = p.x + 4;
      y = ground(x, p.z);
      if (send({})) fast++;
    }
    assert.ok(fast < 20, label + ': no wing speed on foot, accepted ' + fast);
  }
});
