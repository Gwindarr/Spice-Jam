const test = require('node:test');
const assert = require('node:assert/strict');
const Storm = require('../shared/storm');
const World = require('../shared/world');

test('a storm cell crosses the map and ends', () => {
  const storm = Storm.cell();
  const at = age => Storm.sample(storm, 0, 30, 0, age);
  assert.equal(at(0).intensity, 0);
  assert.ok(at(0).wall > 2000, 'the wall starts beyond the map edge');
  const peak = Storm.ageAtPeak(storm, 0, 0);
  assert.equal(at(peak).intensity, 1);
  assert.equal(Math.round(at(peak).wall), -storm.radius, 'the middle is overhead');
  assert.equal(at(Storm.lifetime(storm) + 1).intensity, 0);
  assert.equal(Storm.sample(null, 0, 0, 0, 10).intensity, 0);
  // It is round: the same distance from its middle gives the same storm in every direction.
  const middle = Storm.centre(storm, peak);
  for (const [dx, dz] of [[1, 0], [0, 1], [-0.6, 0.8]]) {
    const inside = storm.radius - 300, outside = storm.radius + 100;
    assert.equal(Storm.sample(storm, middle.x + dx * inside, 0, middle.z + dz * inside, peak).intensity, 1);
    assert.equal(Storm.sample(storm, middle.x + dx * outside, 0, middle.z + dz * outside, peak).intensity, 0);
  }
  // It arrives upwind first, and can be sent over any one spot.
  assert.ok(Storm.sample(storm, -1400 * storm.dirX, 0, -1400 * storm.dirZ, 10).wall < Storm.sample(storm, 1400 * storm.dirX, 0, 1400 * storm.dirZ, 10).wall);
  // It is wider than the map: when its wall reaches the middle, the map's side edges are already in it.
  const reach = (-storm.radius - storm.from) / storm.speed;
  for (const side of [-2000, 2000]) assert.ok(Storm.sample(storm, -storm.dirZ * side - storm.dirX * 900, 0, storm.dirX * side - storm.dirZ * 900, reach).wall < 0);
  const aimed = Storm.cellOver(700, -900);
  const over = Storm.centre(aimed, Storm.ageAtPeak(aimed, 700, -900));
  assert.ok(Math.hypot(over.x - 700, over.z + 900) < 0.01);
});

test('the storm can be flown over, and kills in the open in 12 to 18 seconds', () => {
  const storm = Storm.cell();
  const peak = Storm.ageAtPeak(storm, 0, 0);
  assert.equal(Storm.sample(storm, 0, Storm.CEILING_CLEAR + 1, 0, peak).intensity, 0);
  assert.equal(Storm.sample(storm, 0, Storm.CEILING_FULL, 0, peak).intensity, 1);
  assert.equal(Storm.damageRate(0.2), 0);
  const seconds = 100 / Storm.damageRate(1);
  assert.ok(seconds >= 12 && seconds <= 18, `${seconds}`);
});

test('a closing ring leaves a safe circle that shrinks to its final size', () => {
  const ring = Storm.ring({ x: 100, z: -200, radius: 1000, final: 150, speed: 10 });
  assert.equal(Storm.sample(ring, 100, 0, -200, 0).intensity, 0);
  assert.equal(Storm.sample(ring, 100, 0, 1200, 0).intensity, 1);
  assert.equal(Storm.sample(ring, 100, 0, 400, 0).intensity, 0, 'inside the circle at the start');
  assert.equal(Storm.sample(ring, 100, 0, 400, 60).intensity, 1, 'outside once it has closed');
  assert.equal(Storm.front(ring, 1e6), 150);
  const wind = Storm.windAt(ring, 100, 800);
  assert.ok(wind.z < -0.99, 'the wind blows in towards the centre');
});

test('rock and the city shelter; open dunes do not', () => {
  const terrain = World.createTerrain(0xabcdef);
  const storm = Storm.cell();
  const at = (x, z) => Storm.sheltered(storm, World, terrain, x, World.groundHeight(terrain, x, z), z);
  const rock = terrain.rockPatches[1]; // stands alone: nothing else upwind of it
  const reach = rock.radius + 10;
  assert.equal(at(rock.x + storm.dirX * reach, rock.z + storm.dirZ * reach), true, 'in the lee of a formation');
  assert.equal(at(rock.x - storm.dirX * (reach + 80), rock.z - storm.dirZ * (reach + 80)), false, 'on its windward side');
  let open = 0, covered = 0;
  const city = World.CONFIG.arrakeen;
  for (let x = -1500; x <= 1500; x += 150) for (let z = -1500; z <= 1500; z += 150) {
    if (terrain.rockPatches.some(p => Math.hypot(x - p.x, z - p.z) < p.radius + 60)) continue;
    open++;
    if (at(x, z)) covered++;
  }
  assert.ok(covered / open < 0.08, `${covered} of ${open} open dune spots count as shelter`);
  // The city stands only on a terrain that has one (solo play, for now).
  terrain.city = city;
  assert.equal(at(city.x, city.z), true);
});

test('landmark formations differ, and only the solid ones break the wind', () => {
  const storm = Storm.cell();
  for (const seed of [0xabcdef, 42, 7]) {
    const terrain = World.createTerrain(seed);
    const marked = terrain.rockPatches.filter(p => p.formation);
    assert.ok(marked.length >= 6 && marked.length <= 14, `${marked.length} formations on the map`);
    assert.ok(new Set(marked.map(p => p.formation.kind)).size >= 6, 'at least six different shapes');
    const sizes = marked.map(p => p.formation.radius);
    assert.ok(Math.max(...sizes) > Math.min(...sizes) * 1.5, 'sizes differ');
    marked.forEach((p, i) => assert.notEqual(p.formation.kind, marked[i + 1]?.formation.kind));
    assert.ok(marked.some(p => p.formation.shelter) && marked.some(p => !p.formation.shelter));
    // The same map gives the same formations, so the server and every page agree.
    assert.deepEqual(World.createTerrain(seed).rockPatches.map(p => p.formation), terrain.rockPatches.map(p => p.formation));
    for (const p of marked) {
      // Just downwind of it, with every other patch taken away so only this one counts.
      const alone = { ...terrain, rockPatches: [p] };
      const x = p.x + storm.dirX * (p.radius + 18), z = p.z + storm.dirZ * (p.radius + 18);
      const feet = World.groundHeight(terrain, x, z);
      // The rock the formation stands on can be a cliff in its own right, whatever stands on it.
      const cliff = [8, 16, 26, 38].some(reach => World.groundHeight(terrain, x - storm.dirX * reach, z - storm.dirZ * reach) > feet + 5 + reach * 0.4);
      assert.equal(Storm.sheltered(storm, World, alone, x, feet, z), p.formation.shelter || cliff, `${p.formation.kind} lee`);
      if (p.formation.kind === 'horseshoe') assert.equal(Storm.sheltered(storm, World, alone, p.x, World.groundHeight(terrain, p.x, p.z), p.z), true);
    }
  }
});
