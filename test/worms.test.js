const test = require('node:test');
const assert = require('node:assert/strict');
const World = require('../shared/world');
const Tuning = require('../shared/tuning');
const R = require('../server/worm-rules');
const { createWorms } = require('../server/worms');

const CORE = World.CONFIG.raceSize, WORLD = World.CONFIG.worldSize;
const area = r => (r.maxX - r.minX) * (r.maxZ - r.minZ);
// A straight worm: head at (x, z) travelling along heading, with its body trailing behind.
function worm(x, z, heading, size = 1, segments = 19) {
  const trail = [];
  for (let i = 1; i <= segments; i++) {
    trail.push({ x: x - Math.sin(heading) * i * Tuning.wormBodySpacing, z: z - Math.cos(heading) * i * Tuning.wormBodySpacing });
  }
  return { head: { x, z }, heading, trail, radius: Tuning.wormBodyRadius * size };
}
const EAST = Math.PI / 2, WEST = -Math.PI / 2, NORTH = 0;

test('one worm has the whole map; two get halves, four get quadrants, and any count covers the core', () => {
  assert.deepEqual(R.ranges(1, CORE, WORLD), [{ minX: -WORLD / 2, maxX: WORLD / 2, minZ: -WORLD / 2, maxZ: WORLD / 2 }]);
  const two = R.ranges(2, CORE, WORLD);
  assert.deepEqual(two, [{ minX: -CORE / 2, maxX: 0, minZ: -CORE / 2, maxZ: CORE / 2 }, { minX: 0, maxX: CORE / 2, minZ: -CORE / 2, maxZ: CORE / 2 }]);
  const four = R.ranges(4, CORE, WORLD);
  assert.equal(new Set(four.map(r => JSON.stringify(r))).size, 4);
  for (const r of four) assert.equal(area(r), CORE * CORE / 4);
  for (const count of [2, 3, 4, 5, 6, 7, 9, 16]) {
    const list = R.ranges(count, CORE, WORLD);
    assert.equal(list.length, count);
    assert.equal(list.reduce((sum, r) => sum + area(r), 0), CORE * CORE, count + ' ranges cover the core exactly');
  }
});

test('every point belongs to exactly one range, and sand beyond the core belongs to the nearest', () => {
  const four = R.ranges(4, CORE, WORLD);
  assert.equal(R.rangeAt(four, -500, -500), 0);
  assert.equal(R.rangeAt(four, 500, -500), 1);
  assert.equal(R.rangeAt(four, -500, 500), 2);
  assert.equal(R.rangeAt(four, 500, 500), 3);
  assert.equal(R.rangeAt(four, 3900, 3900), 3, 'the outer desert');
  assert.equal(R.rangeAt(four, -3900, 10), 2);
  assert.equal(R.rangeAt(R.ranges(1, CORE, WORLD), 3900, -3900), 0);
  for (const count of [3, 5, 7]) {
    const list = R.ranges(count, CORE, WORLD);
    for (let x = -3950; x <= 3950; x += 395) for (let z = -3950; z <= 3950; z += 395) {
      const id = R.rangeAt(list, x, z);
      assert.ok(id >= 0 && id < count, `${count} ranges: (${x}, ${z}) has an owner`);
    }
  }
  assert.deepEqual(R.clampToRange(four[0], 500, -2500, 60), { x: -60, z: -1940 });
});

test('the first worm is the standard size and the rest are fixed by the map seed', () => {
  assert.equal(R.size(123, 0, Tuning), 1);
  const sizes = [1, 2, 3, 4, 5, 6, 7].map(id => R.size(11259375, id, Tuning));
  for (const s of sizes) assert.ok(s >= Tuning.wormSizeMin && s <= Tuning.wormSizeMax, 'size ' + s);
  assert.deepEqual(sizes, [1, 2, 3, 4, 5, 6, 7].map(id => R.size(11259375, id, Tuning)), 'the same every time');
  assert.ok(new Set(sizes).size > 3, 'worms differ');
  assert.notDeepEqual(sizes, [1, 2, 3, 4, 5, 6, 7].map(id => R.size(42, id, Tuning)), 'another map, other worms');
});

test('a smaller worm turns tighter than a larger one, and the standard worm is unchanged', () => {
  assert.equal(R.turnScale(1, Tuning), 1);
  assert.ok(R.turnScale(0.85, Tuning) > 1 && R.turnScale(1.2, Tuning) < 1);
  assert.ok(R.turnScale(0.85, Tuning) > R.turnScale(0.95, Tuning));
  // The same hard turn for a little over half a second: how far round has each worm come?
  const turned = size => {
    const w = { position: { x: 0, z: 0 }, velocity: { x: 0, z: -Tuning.wormRideSpeed } };
    const args = size === null ? [] : [Infinity, R.turnScale(size, Tuning)];
    for (let i = 0; i < 6; i++) World.stepWormRide(w, 2.5, 0, 0.1, Tuning, ...args);
    return R.headingDiff(Math.atan2(w.velocity.x, w.velocity.z), Math.PI);
  };
  assert.ok(turned(0.85) > turned(1) + 3 && turned(1) > turned(1.2) + 3, `${turned(0.85)} > ${turned(1)} > ${turned(1.2)}`);
  assert.equal(turned(1), turned(null), 'callers that pass no turn factor get the standard worm');
});

test('worms running alongside are tolerated; worms far apart are nothing to each other', () => {
  const gap = 40, side = 2 * Tuning.wormBodyRadius + gap;
  const c = R.contact(worm(0, 0, NORTH), worm(side, -30, NORTH), Tuning);
  assert.equal(c.kind, 'parallel');
  assert.ok(Math.abs(c.gap - gap) < 8, 'gap ' + c.gap);
  assert.deepEqual(c.push, { a: 0, b: 0 });
  assert.deepEqual(R.outcome('parallel', 1, 1, Tuning).a, { stun: 0, energy: 0, recoil: 0, speedKeep: 1 });
  assert.equal(R.contact(worm(0, 0, NORTH), worm(900, 0, NORTH), Tuning).kind, 'none');
  // Passing at a wide angle without touching is not "alongside".
  assert.equal(R.contact(worm(0, 0, NORTH), worm(side - 20, 0, WEST), Tuning).kind, 'none');
});

test('bodies that touch are a glancing collision, whatever the angle, unless the heads meet face to face', () => {
  // A head driven into the middle of another worm's body.
  const side = R.contact(worm(-40, -200, EAST), worm(0, 0, NORTH), Tuning);
  assert.equal(side.kind, 'glance');
  assert.ok(side.gap < 0 && side.push.a > 0 && side.push.b === 0, 'the head is pushed off the body');
  // Alongside but overlapping.
  assert.equal(R.contact(worm(0, 0, NORTH), worm(50, -40, NORTH), Tuning).kind, 'glance');
  // Facing opposite ways but passing flank to flank, heads well apart.
  assert.equal(R.contact(worm(0, 0, NORTH), worm(50, -400, Math.PI), Tuning).kind, 'glance');
  // Face to face.
  const face = R.contact(worm(-25, 0, EAST), worm(25, 0, WEST), Tuning);
  assert.equal(face.kind, 'headon');
  assert.ok(face.angle >= Tuning.wormHeadonAngle);
});

test('the push between two touching worms takes them exactly apart', () => {
  for (const [a, b] of [[worm(-25, 0, EAST), worm(25, 0, WEST)], [worm(-40, -200, EAST), worm(0, 0, NORTH)],
    [worm(-25, 0, EAST, 0.85), worm(25, 0, WEST, 1.2)]]) {
    const c = R.contact(a, b, Tuning);
    a.head.x += c.normal.x * c.push.a; a.head.z += c.normal.z * c.push.a;
    b.head.x -= c.normal.x * c.push.b; b.head.z -= c.normal.z * c.push.b;
    assert.ok(Math.abs(R.contact(a, b, Tuning).gap) < 0.01, 'bodies just touching after the push');
  }
  const uneven = R.contact(worm(-25, 0, EAST, 0.85), worm(25, 0, WEST, 1.2), Tuning);
  assert.ok(uneven.push.a > uneven.push.b, 'the smaller worm gives way more');
});

test('a glancing touch costs steering for a moment, longer for the smaller worm', () => {
  const even = R.outcome('glance', 1, 1, Tuning);
  assert.deepEqual(even.a, { stun: Tuning.wormGlanceStun, energy: 0, recoil: 0, speedKeep: 1 });
  assert.deepEqual(even.b, even.a);
  const uneven = R.outcome('glance', 0.85, 1.2, Tuning);
  assert.ok(uneven.a.stun > Tuning.wormGlanceStun && uneven.b.stun < Tuning.wormGlanceStun);
  assert.equal(uneven.a.energy, 0);
});

test('a head-on throws both worms back, and the smaller one is hurt more', () => {
  const even = R.outcome('headon', 1, 1, Tuning);
  assert.deepEqual(even.a, { stun: Tuning.wormHeadonStun, energy: Tuning.wormHeadonEnergyLoss,
    recoil: Tuning.wormHeadonRecoil, speedKeep: Tuning.wormHeadonSpeedKeep });
  assert.ok(even.a.stun > Tuning.wormGlanceStun, 'steering is lost for longer than in a glancing touch');
  const { a: small, b: big } = R.outcome('headon', 0.85, 1.2, Tuning);
  assert.ok(small.stun > even.a.stun && big.stun < even.a.stun);
  assert.ok(small.energy > even.a.energy && big.energy < even.a.energy);
  assert.ok(small.recoil > even.a.recoil && big.recoil < even.a.recoil);
  assert.ok(small.speedKeep < even.a.speedKeep && big.speedKeep > even.a.speedKeep);
  assert.ok(big.stun > 0 && big.recoil > 0, 'the larger worm still recoils');
  // The same pair the other way round gives the mirror image.
  assert.deepEqual(R.outcome('headon', 1.2, 0.85, Tuning).b, small);
  assert.ok(R.severity(0.5, 5, Tuning) <= 2 && R.severity(5, 0.5, Tuning) >= 0.5, 'kept within bounds');
});

test('a ridden worm shies from a head-on meeting, more as it closes, and only then', () => {
  const me = worm(0, 0, EAST);
  const forward = yaw => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });
  const yawNow = Math.atan2(-Math.sin(EAST), -Math.cos(EAST)); // camera convention
  for (const offset of [12, -12]) {
    const other = worm(180, offset, WEST);
    const veer = R.headonVeer(me, other, Tuning);
    assert.ok(Math.abs(veer) > 0 && Math.abs(veer) <= Tuning.wormHeadonVeer);
    const to = { x: 180, z: offset }, len = Math.hypot(to.x, to.z);
    const toward = f => (f.x * to.x + f.z * to.z) / len;
    assert.ok(toward(forward(yawNow + veer)) < toward(forward(yawNow)), 'it turns away from the other head');
    assert.ok(Math.abs(R.headonVeer(me, worm(80, offset, WEST), Tuning)) > Math.abs(veer), 'harder when closer');
  }
  assert.equal(R.headonVeer(me, worm(180, 0, EAST), Tuning), 0, 'not for a worm going the same way');
  assert.equal(R.headonVeer(me, worm(-180, 0, WEST), Tuning), 0, 'not for one behind');
  assert.equal(R.headonVeer(me, worm(Tuning.wormAvoidDistance + 50, 0, WEST), Tuning), 0, 'not for one far off');
});

// The module itself, with a stand-in for the server around it.
function world(count) {
  const terrain = World.createTerrain(7), players = new Map(), events = [];
  let now = 0;
  const worms = createWorms({
    count, seed: 11259375, terrain, players, noiseHotspots: [], nodes: () => [],
    emit: (name, data) => events.push({ name, data }), surfaceAt: () => 'sand', worldTime: () => now,
    movedPayload: p => p, spiceCarry: () => 0, maxRunSpeed: 27, respawnSeconds: 32,
    isSpawnProtected: p => Boolean(p.protected), consumeThumper: () => {}, strikeCraft: () => {},
    killPlayer: (player, worm, crushed) => { player.health = 0; player.crushed = !!crushed; },
  });
  const place = (w, x, z, vx, vz, state) => {
    Object.assign(w.worm, { state, phase: 'idle' });
    Object.assign(w.worm.position, { x, z });
    Object.assign(w.worm.velocity, { x: vx, z: vz });
  };
  const rider = (id, w) => {
    const p = { id, x: w.worm.position.x, z: w.worm.position.z, health: 100, rotY: 0 };
    players.set(id, p);
    return p;
  };
  const tick = (dt = 0.1) => { now += dt; worms.tick(dt); };
  const gap = (a, b) => R.contact(a.body(), b.body(), Tuning).gap;
  return { worms, events, players, place, rider, tick, gap };
}

test('only the nearest neighbor hears the border, including beyond the core', () => {
  const list = R.ranges(4, CORE, WORLD);
  const band = Tuning.wormTerritoryOverlap;
  const hearing = (x, z) => list.map((_, id) => id).filter(id => R.hears(list, id, x, z, band));
  assert.deepEqual(hearing(-band, -600), [0, 1]);
  assert.deepEqual(hearing(band + 1, -600), [1]);
  assert.deepEqual(hearing(600, -1), [1, 3]);
  assert.deepEqual(hearing(0, 0), [2, 3]);
  assert.deepEqual(hearing(-1, WORLD / 2 - 1), [2, 3]);
  assert.deepEqual(hearing(CORE / 2, 600), [3]);
});

test('a border thumper alerts home first and draws one neighbor from its own side', () => {
  const { worms, players, tick } = world(4);
  const p = { id: 'border', x: 20, z: 600, health: 100, surfaceType: 'rock' };
  players.set(p.id, p);
  worms.pulse(p, { ...p, kind: 'thumper', strength: 1 }, () => {});
  const awake = () => worms.all.filter(w => w.worm.state !== 'off_map').map(w => w.id);
  assert.deepEqual(awake(), [3]);
  for (let i = 0; i < 50 && awake().length === 1; i++) tick();
  assert.deepEqual(awake(), [2, 3]);
  assert.ok(worms.all[2].worm.position.x < 0);
});

test('a planted pulse outlasts the cooldown of its own worm and cannot relocate or refresh it', () => {
  const { worms, players, tick } = world(4);
  const p = { id: 'planter', x: 600, z: 600, health: 100, surfaceType: 'rock' };
  const data = { x: p.x, z: p.z, kind: 'thumper', strength: 1 };
  players.set(p.id, p);
  const worm = worms.all[3].worm;
  worm.cooldown = Tuning.wormCooldownDuration;
  const pulse = (signal = data, now = 0) => worms.pulse(p, signal, () => {}, now);
  assert.equal(pulse({ ...data, x: 620 }), null);
  const duration = pulse();
  assert.equal(duration, Tuning.thumperDuration + Tuning.wormCooldownDuration);
  assert.equal(pulse({ ...data, z: 606 }, 1000), null);
  p.x = 1100;
  for (let i = 1; i < duration * 10; i++) {
    if (i % 9 === 0) assert.ok(Math.abs(pulse(data, i * 100) - (duration - i / 10)) < .01);
    tick();
    if (i < Tuning.wormCooldownDuration * 10) assert.equal(worm.state, 'off_map');
    if (worm.phase === 'breach') {
      assert.ok(i / 10 >= Tuning.wormCooldownDuration + 8);
      assert.ok(Math.hypot(worm.target.x - data.x, worm.target.z - data.z) < 2);
      return;
    }
  }
  assert.fail('planted thumper expired before breach');
});

test('edge and outer desert thumpers spawn the responding worm 300–500 metres away in its territory', () => {
  const { worms } = world(16);
  for (const [x, z] of [[-1, -1], [995, 995], [1999, 1999], [4510, -5100], [-5970, 5960]]) {
    const id = R.rangeAt(worms.ranges, x, z);
    for (let i = 0; i < 20; i++) {
      worms.reset();
      worms.alert({ x, z, source: 'thumper' });
      const w = worms.all[id].worm;
      assert.equal(w.state, 'inbound');
      const d = Math.hypot(w.position.x - x, w.position.z - z);
      assert.ok(d >= Tuning.wormSpawnMinDistance && d <= Tuning.wormSpawnMaxDistance, d);
      assert.equal(R.rangeAt(worms.ranges, w.position.x, w.position.z), id);
    }
  }
});

test('a charging head takes exposed players on its first pass, even en route to a different lure', () => {
  for (const mode of ['inbound', 'hunting']) {
    const { worms, events, players, tick, place } = world(1);
    const hunter = worms.all[0];
    place(hunter, -24, 0, 48, 0, mode);
    const target = { x: 200, z: 0 };
    hunter.worm.targetHotspot = target;
    const player = { id: 'runner', health: 100, surfaceType: 'sand', x: 0, z: 0,
      thumperActive: true, thumperX: target.x, thumperZ: target.z, thumperSignal: 1 };
    players.set(player.id, player);
    tick();
    assert.equal(player.health, 0, mode);
    assert.equal(hunter.worm.phase, 'devour');
    assert.deepEqual(hunter.worm.target, hunter.worm.position);
    assert.ok(hunter.worm.target.x < 0);
    assert.equal(events.filter(e => e.name === 'wormStrike').length, 0, 'no separate area strike');
    for (let i = 0; i < 78; i++) tick();
    assert.equal(hunter.worm.phase, 'recover');
    for (let i = 0; i < 8; i++) tick();
    assert.equal(hunter.worm.state, 'retreat');
  }
});

test('mouth contact respects size, misses, rock, flight and protected spawns', () => {
  const head = { x: 50, z: 0 }, crossing = { x: 0, z: 22 };
  assert.equal(World.wormHeadContact(-50, 0, head, crossing, 1, Tuning), false);
  assert.equal(World.wormHeadContact(-50, 0, head, crossing, 1.2, Tuning), true);
  for (const surfaceType of ['rock', 'air', 'sand']) {
    const { worms, players, tick, place } = world(1);
    place(worms.all[0], -5, 0, 48, 0, 'inbound');
    worms.all[0].worm.targetHotspot = head;
    const p = { id: 'safe', x: 0, z: 0, health: 100, surfaceType, protected: surfaceType === 'sand' };
    players.set(p.id, p);
    tick();
    assert.equal(p.health, 100);
  }
});

test('the moving body crushes a player in its path without swallowing bystanders or the rider', () => {
  const { worms, players, tick, place, rider } = world(1);
  const w = worms.all[0];
  place(w, 0, 0, 38, 0, 'retreat');
  w.worm.targetHotspot = { x: 900, z: 0 };
  const first = { id: 'first', x: 8, z: 0, surfaceType: 'sand', health: 100 };
  players.set(first.id, first);
  tick();
  assert.equal(first.crushed, true);
  assert.equal(w.worm.phase, 'idle');
  const driver = rider('driver', w);
  driver.surfaceType = 'sand';
  driver.z += 40;
  worms.mount(driver);
  assert.equal(w.worm.riderId, driver.id, 'still possible to mount from the side');
  for (let i = 0; i < 16; i++) tick();
  const flank = { id: 'flank', x: 21, z: 8, surfaceType: 'sand', health: 100,
    crouching: true, holstered: true, cloakUntil: Date.now() + 12000 };
  const beside = { ...flank, id: 'beside', z: 45 };
  players.set(flank.id, flank);
  players.set(beside.id, beside);
  tick();
  assert.equal(flank.crushed, true, 'a sand cloak cannot protect against the body of a passing worm');
  assert.equal(flank.health, 0);
  assert.equal(beside.health, 100);
  assert.equal(driver.health, 100);
  assert.equal(w.worm.riderId, driver.id);
});

test('leaping from the back is safe only until the rider clears that worm', () => {
  const { worms, rider, place, tick } = world(1);
  const w = worms.all[0];
  place(w, 0, 0, 38, 0, 'retreat');
  const p = rider('jumper', w);
  worms.mount(p);
  for (let i = 0; i < 15; i++) tick();
  worms.dismount(p.id);
  assert.equal(w.worm.state, 'retreat');
  for (let i = 0; i < 5; i++) tick();
  assert.equal(p.health, 100);
  p.z += 100;
  tick();
  Object.assign(p, w.worm.position);
  tick();
  assert.equal(p.health, 0);
  assert.equal(p.crushed, true);
});

test('a worm victim returns to the far side of their own rock base', () => {
  for (const [team, base] of Object.entries(World.CONFIG.bases)) {
    for (const [dx, dz] of [[40, 0], [-40, 0], [0, -40], [40, -340], [1000, 180]]) {
      const site = { x: base.x + dx, z: base.z + dz };
      const spawn = World.wormRespawnPoint(team, site);
      assert.ok(World.isOnBasePlatform(spawn.x, spawn.z));
      assert.ok(Math.hypot(spawn.x - base.x, spawn.z - base.z) <= 18);
      assert.ok(Math.hypot(spawn.x - site.x, spawn.z - site.z) > Tuning.wormKillRadius);
      for (const [x, z] of [[0, -10], [-14, 7], [-16, 3]]) {
        assert.ok(Math.hypot(spawn.x - base.x - x, spawn.z - base.z - z) >= 10);
      }
    }
  }
});

test('sand pulls hardest near the center and only while the worm is coming up', () => {
  const { worms } = world(3);
  const [standard, small, large] = worms.all;
  const runner = { x: 48, z: 0, surfaceType: 'sand' };
  function warn(w) {
    Object.assign(w.worm, { phase: 'warning', timer: 0.5 });
    Object.assign(w.worm.target, { x: 0, z: 0 });
  }
  assert.equal(worms.sandFlow(runner), null);
  warn(standard);
  const speed = worms.sandFlow(runner).speed;
  assert.ok(speed > 0 && speed < Tuning.playerSpeed * Tuning.playerRunMultiplier);
  assert.ok(worms.sandFlow({ ...runner, x: 5 }).speed > Tuning.playerSpeed * Tuning.playerRunMultiplier);
  assert.equal(worms.sandFlow({ ...runner, surfaceType: 'rock' }), null);
  assert.equal(worms.sandFlow({ ...runner, x: Tuning.wormPullRadius }), null);
  warn(small);
  assert.equal(worms.sandFlow(runner).speed, speed, 'overlapping currents do not stack');
  warn(large);
  assert.equal(worms.sandFlow(runner).target, large.worm.target);
  assert.ok(worms.sandFlow(runner).speed > speed);
});

test('a larger worm can catch a runner that would clear a smaller mouth', () => {
  for (const id of [1, 2]) {
    const { worms, players, events, tick } = world(3);
    const w = worms.all[id];
    const player = { id: 'runner', surfaceType: 'sand', health: 100, x: 36, z: 0 };
    players.set(player.id, player);
    Object.assign(w.worm.target, { x: 0, z: 0 });
    Object.assign(w.worm, { phase: 'breach', timer: Tuning.wormBreachDuration - Tuning.wormStrikeDelay - 0.01 });
    tick();
    assert.equal(events.find(e => e.name === 'wormStrike').data.radius, Tuning.wormKillRadius * w.size);
    assert.equal(player.health === 0, id === 2);
  }
});

test('devour snapshots each victim and the mouth of the striking worm', () => {
  const { worms, events } = world(2);
  const striker = worms.all[1];
  Object.assign(striker.worm.target, { x: 55, z: -25 });
  const player = { id: 'runner', x: 35, y: 7, z: -14, rotY: 1.25 };
  striker.emitDevourStart(player);
  player.x = 0;
  striker.worm.target.z = 0;
  const { data } = events.find(e => e.name === 'wormDevourStart');
  assert.equal(data.wormId, 1);
  assert.equal(data.victimId, 'runner');
  assert.deepEqual(data.start, { x: 35, y: 7, z: -14, rotY: 1.25 });
  assert.deepEqual(data.target, { x: 55, z: -25 });
});

test('one driver per worm: a player mounts the nearest worm in reach and cannot drive two', () => {
  const { worms, place, rider, events } = world(2);
  const [a, b] = worms.all;
  place(a, 0, 0, 40, 0, 'retreat'); place(b, 70, 0, 40, 0, 'retreat');
  const p = rider('p', b); p.x = 60;
  assert.equal(worms.mount(p), true);
  assert.equal(worms.driving('p'), b, 'the nearer of the two');
  assert.equal(worms.mount(p), false, 'already driving');
  assert.equal(a.worm.riderId, undefined);
  const q = rider('q', a); q.x = 60;
  assert.equal(worms.mount(q), true);
  assert.equal(worms.driving('q'), a, 'the other worm is taken');
  assert.deepEqual(events.filter(e => e.name === 'wormRide').map(e => [e.data.wormId, e.data.riderId]), [[1, 'p'], [0, 'q']]);
  worms.steer('p', 1.25, 2);
  assert.equal(b.worm.rideYaw, 1.25); assert.equal(b.worm.rideThrottle, 2); assert.notEqual(a.worm.rideYaw, 1.25);
  worms.drop('p', 'lost');
  assert.equal(worms.driving('p'), null); assert.equal(worms.driving('q'), a);
  assert.equal(worms.state().length, 2);
  assert.equal(worms.first().wormId, 0);
});

test('two ridden worms driven straight at each other collide head-on, recoil and never pass through', () => {
  const { worms, place, rider, tick, gap, events } = world(2);
  const [a, b] = worms.all;
  place(a, -260, 0, 60, 0, 'retreat'); place(b, 260, 0, -60, 0, 'retreat');
  worms.mount(rider('p', a)); worms.mount(rider('q', b));
  assert.ok(a.size !== b.size);
  let worst = Infinity, energyBefore = null, recoiled = null;
  for (let i = 0; i < 160; i++) {
    // Both drivers steer for the other head, fighting the worms' own shying.
    for (const [id, me, other] of [['p', a, b], ['q', b, a]]) {
      worms.steer(id, Math.atan2(-(other.worm.position.x - me.worm.position.x), -(other.worm.position.z - me.worm.position.z)), 1);
    }
    if (!events.some(e => e.name === 'wormJolt')) energyBefore = [a.worm.energy, b.worm.energy];
    tick();
    if (a.worm.state === 'off_map' || b.worm.state === 'off_map') break;
    worst = Math.min(worst, gap(a, b));
    if (events.some(e => e.name === 'wormJolt') && recoiled === null && i > 0) recoiled = [a.worm.stun, b.worm.stun, a.worm.energy, b.worm.energy];
  }
  assert.ok(worst > -1, 'bodies never overlap after a tick: ' + worst);
  const jolts = events.filter(e => e.name === 'wormJolt');
  assert.ok(jolts.length >= 1, 'they collided');
  assert.equal(jolts[0].data.kind, 'headon');
  assert.deepEqual(jolts[0].data.wormIds, [0, 1]);
  const small = a.size < b.size ? 0 : 1;
  assert.ok(jolts[0].data.stun[small] > jolts[0].data.stun[1 - small], 'the smaller worm is out of control for longer');
  assert.ok(recoiled[0] > 0 && recoiled[1] > 0, 'both lose steering');
  assert.ok(energyBefore[small] - recoiled[2 + small] > energyBefore[1 - small] - recoiled[3 - small], 'and the smaller loses more energy');
  assert.ok(energyBefore[1 - small] - recoiled[3 - small] > 5, 'the larger loses some too');
});

test('a collision takes steering away from the driver for a moment', () => {
  const { worms, place, rider, tick, events } = world(2);
  const [a, b] = worms.all;
  // b lies still across a's path: a drives into its flank.
  place(b, 0, 200, 0, 0.6, 'retreat'); b.worm.heading = 0;
  for (let i = 1; i <= 19; i++) b.tick(0); // no trail yet: lay one by hand
  place(a, -200, 0, 60, 0, 'retreat');
  worms.mount(rider('p', a)); worms.mount(rider('q', b));
  for (let z = 200; z >= -200; z -= 20) { b.worm.position.z = z; b.worm.velocity.z = -1; tick(0); }
  b.worm.position.z = -200;
  let jolt = null;
  for (let i = 0; i < 80 && !jolt; i++) {
    worms.steer('p', Math.atan2(-1, 0), 1); // due east
    tick();
    jolt = events.find(e => e.name === 'wormJolt');
  }
  assert.ok(jolt, 'a ran into b');
  assert.equal(jolt.data.kind, 'glance');
  assert.ok(a.worm.stun > 0);
  const held = a.worm.rideYaw;
  worms.steer('p', 3, 2);
  assert.equal(a.worm.rideYaw, held, 'steering is ignored while the worm is out of control');
  assert.equal(a.worm.state, 'ridden', 'a glancing touch does not end the ride');
  for (let i = 0; i < 40; i++) tick();
  if (a.worm.state === 'ridden') { worms.steer('p', 3, 2); assert.equal(a.worm.rideYaw, 3, 'and comes back'); }
});

test('wild worms heading for each other break off and never meet', () => {
  const { worms, place, tick, gap, players } = world(2);
  const [a, b] = worms.all;
  players.set('watcher', { id: 'watcher', x: 0, z: 60, health: 100, surfaceType: 'rock' }); // someone near keeps them up
  place(a, -300, 0, 38, 0, 'retreat'); place(b, 300, 0, -38, 0, 'retreat');
  a.worm.targetHotspot = { x: 300, z: 0 }; b.worm.targetHotspot = { x: -300, z: 0 };
  a.worm.retreatTime = b.worm.retreatTime = 20; // already at full retreat speed
  let closest = Infinity;
  for (let i = 0; i < 120; i++) {
    a.worm.retreatTime = Math.min(a.worm.retreatTime, 12); b.worm.retreatTime = Math.min(b.worm.retreatTime, 12);
    tick();
    if (a.worm.state === 'off_map' || b.worm.state === 'off_map') break;
    closest = Math.min(closest, gap(a, b));
  }
  assert.ok(closest > 40, 'they kept apart: ' + closest);
  assert.ok(closest < Tuning.wormKeepApart + 20, 'having come close enough to notice each other: ' + closest);
});

test('a rider can steer beyond the overlap into another home range', () => {
  const { worms, place, rider, tick } = world(4);
  const home = worms.all[0];
  place(home, -50, -600, 60, 0, 'retreat');
  worms.mount(rider('driver', home));
  for (let i = 0; i < 60; i++) {
    worms.steer('driver', -Math.PI / 2, 1);
    tick();
  }
  assert.equal(home.worm.state, 'ridden');
  assert.ok(home.worm.position.x > Tuning.wormTerritoryOverlap);
  assert.equal(R.rangeAt(worms.ranges, home.worm.position.x, home.worm.position.z), 1);
});
