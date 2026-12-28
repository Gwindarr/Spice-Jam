const test = require('node:test');
const assert = require('node:assert/strict');
const World = require('../world');
const Rules = require('../game-rules');
const terrain = World.createTerrain(0xabcdef);
const BASE = World.CONFIG.playerStart, EDGE = World.CONFIG.worldSize / 2 - 70;
function player(id = 'a', x = BASE.x, z = BASE.z) {
  const p = { id, x, z, y: World.groundHeight(terrain, x, z), rotY: 0, health: 100, equipped: 'knife' };
  Rules.reset(p, 1000);
  return p;
}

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
  assert.equal(at(aboard, 0, 290), true);
  assert.equal(at(aboard, 0, 291), false, 'aboard: still a ceiling');
  assert.equal(at(aboard, 40, 0), false, 'aboard: still a speed limit');
  assert.equal(at(aboard, 200, 0, {}, 2000), false, 'aboard: no teleporting');
});

test('craft: boarding rules, exit only where a player could stand, return to pad', () => {
  const { createVehicles, RETURN_AFTER_MS } = require('../vehicles');
  let clock = 1000; const sent = [];
  const v = createVehicles({ terrain, broadcast: (name, data) => sent.push([name, data]), now: () => clock });
  const pad = World.RAPTOR_PADS[0];
  const pilot = { ...player('p', pad.x + 3, pad.z), team: 'fremen' };
  const other = { ...player('q', pad.x - 3, pad.z), team: 'fremen' };
  assert.equal(World.RAPTOR_PADS.length, 6);
  assert.equal(World.RAPTOR_PADS.filter(p => p.model === 'lighter').length, 2);
  assert.equal(World.RAPTOR_PADS.filter(p => p.model === 'raptor').length, 2);
  assert.equal(World.RAPTOR_PADS.filter(p => p.model === 'dragonfly').length, 2);
  assert.equal(v.board({ ...pilot, x: pad.x + 40 }, 'fremen'), 'far');
  assert.equal(v.board({ ...pilot, spiceCarry: 2 }, 'fremen'), 'spice');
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
  Object.assign(pilot, { x: open.x, z: open.z, y: ground + 60 });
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

  clock += RETURN_AFTER_MS + 1;
  assert.equal(v.tick(), true);
  const home = v.state().find(c => c.id === 'fremen');
  assert.deepEqual([home.x, home.z, home.y], [pad.x, pad.z, null], 'abandoned craft returns to its pad');

  assert.equal(v.board({ ...other, id: 'q' }, 'fremen'), null);
  const q = { ...other, id: 'q', vehicle: 'raptor' };
  Object.assign(q, { x: open.x, z: open.z });
  v.release(q, { home: true });
  assert.equal(v.state().find(c => c.id === 'fremen').x, pad.x, 'a dead pilot\'s craft goes home');
});

test('dragonfly thopter pads: board, fly, exit, and return to pad cleanly alongside Raptor Scouts', () => {
  const { createVehicles, RETURN_AFTER_MS } = require('../vehicles');
  let clock = 5000;
  const v = createVehicles({ terrain, broadcast: () => {}, now: () => clock });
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
  Object.assign(pilot, { x: open.x, z: open.z, y: ground + 50 });
  assert.equal(v.onMove(pilot, { vehicleMode: 'jet' }), true, 'dragonfly airborne in jet mode');
  assert.equal(v.exit(pilot), false, 'cannot exit dragonfly mid-air');

  Object.assign(pilot, { y: ground });
  assert.equal(v.onMove(pilot, { vehicleMode: 'landed' }), false);
  assert.equal(v.exit(pilot), true, 'can exit landed dragonfly');
  assert.equal(pilot.vehicle, null);

  clock += RETURN_AFTER_MS + 1;
  assert.equal(v.tick(), true);
  const home = v.state().find(c => c.id === dfPad.id);
  assert.deepEqual([home.x, home.z, home.y, home.model], [dfPad.x, dfPad.z, null, 'dragonfly']);
});

test('guild lighter pads: orbital ceiling, Heighliner deck exit, on-foot sanctum walk, and Guild Peace', () => {
  const { createVehicles, RETURN_AFTER_MS } = require('../vehicles');
  let clock = 8000;
  const v = createVehicles({ terrain, broadcast: () => {}, now: () => clock });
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
  Object.assign(pilot, { x: hl.navigatorPos.x, y: hl.navigatorPos.y, z: hl.navigatorPos.z + 6 });
  pilot.lastMoveAt = clock + 3000;
  pilot.moveBudget = 3;
  assert.equal(Rules.move(pilot, { x: hl.navigatorPos.x, y: hl.navigatorPos.y, z: hl.navigatorPos.z + 4, rotY: 0, equipped: 'maula' }, terrain, clock + 3500), true, 'can walk in Navigator Sanctum');

  // Guild Peace blocks combat inside the Heighliner
  pilot.equipped = 'maula';
  const bystander = { ...player('gl2', hl.x + 2, hl.z + 18), y: hl.deckY, team: 'harkonnen' };
  assert.equal(Rules.fireDart(pilot, { direction: { x: 0, y: 0, z: 1 } }, clock + 4000), false, 'Guild Peace blocks firing darts');
  pilot.equipped = 'knife';
  assert.equal(Rules.hit(pilot, bystander, 'knife', terrain, clock + 4500), 0, 'Guild Peace blocks melee hits');

  // Abandoned Lighter returns to its pad after RETURN_AFTER_MS
  clock += RETURN_AFTER_MS + 1;
  assert.equal(v.tick(), true);
  const home = v.state().find(c => c.id === pad.id);
  assert.deepEqual([home.x, home.z, home.y, home.model], [pad.x, pad.z, null, 'lighter']);
});
