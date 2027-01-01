const test = require('node:test');
const assert = require('node:assert/strict');
const World = require('../shared/world');
const { Atlas } = World;
const seed = 0xabcdef;

test('12 km sector preserves the coordinates of legacy chart edits and exposes the new rim', () => {
  assert.equal(World.CONFIG.worldSize, 12000);
  assert.equal(Atlas.SIDE, 49);
  const cells = Array(33 * 33).fill(0);
  cells[20 * 33 + 4] = 2; // x -3000, z +1000
  cells[16 * 33 + 16] = 3; // the race remains immutable
  const migrated = Atlas.create(seed, cells.join(''));
  assert.equal(migrated.cells[28 * Atlas.SIDE + 12], 2);
  assert.equal(migrated.cells[24 * Atlas.SIDE + 24], 0);
  assert.equal(migrated.cells[0], Atlas.create(seed).cells[0]);
  Atlas.paint(migrated, 5500, -5500, 3);
  const replay = Atlas.create(seed, migrated.cells.join(''));
  assert.deepEqual(replay.cells, migrated.cells);
  assert.ok(Atlas.isRock(Atlas.sample(replay, 5500, -5500)));
});

test('survey areas drive terrain scale, rock safety and relief', () => {
  const terrain = World.createTerrain(seed);
  const sample = (x, z) => Atlas.sample(terrain.atlas, x, z);
  for (const [x,z,id] of [[-700,-700,0], [1180,-3690,1], [-408,-3010,2], [-2720,190,3], [3275,2700,4]]) {
    assert.equal(Atlas.dominant(sample(x, z)), id);
    assert.equal(World.isBedrock(terrain, x, z), id === 2 || id === 3);
  }
  const relief = (x, z) => {
    const heights = Array.from({length: 81}, (_, i) => World.duneHeight(terrain, x + i * 5, z));
    return Math.max(...heights) - Math.min(...heights);
  };
  assert.ok(relief(-3300, -300) < 1);
  assert.ok(relief(3000, 2700) > 35);
  assert.ok(World.duneHeight(terrain, -408, -3010) > 75);
});

test('Shield Wall keeps a low pass between broken cliff bands across seeds', () => {
  for (const key of [seed, 0, 1, 6, 11, 33, 211, 350]) {
    const t = World.createTerrain(key);
    const h = (x,z) => World.duneHeight(t, x, z);
    let summit = 0, floor = 0, steep = 0;
    for (let z = -2400; z >= -3480; z -= 4) {
      floor = Math.max(floor, h(-250, z));
      const y = h(-550, z);
      summit = Math.max(summit, y);
      // A rise of twelve metres in four horizontal metres exceeds 71 degrees.
      if (Math.abs(y - h(-550, z + 4)) > 12) {
        steep++;
        assert.ok(World.isBedrock(t, -550, z));
      }
    }
    assert.ok(floor < 50, 'the northbound gap stays open');
    assert.ok(summit - floor > 245, 'the west rim towers over the pass');
    assert.ok(steep >= 10, 'the escarpment has sustained steep faces');
  }
});

test('a painted wall reproduces the same cliffs when the chart is reopened', () => {
  const t = World.createTerrain(seed);
  const x = -3000, z = 0;
  const old = World.duneHeight(t, x, z);
  Atlas.paint(t.atlas, x, z, 2);
  const copy = World.createTerrain(seed, undefined, t.atlas.cells.join(''));
  assert.ok(World.duneHeight(t, x, z) - old > 150);
  for (let i = 0; i <= 600; i += 4) {
    assert.equal(World.duneHeight(t, x + i, z), World.duneHeight(copy, x + i, z));
    assert.equal(World.isBedrock(t, x + i, z), World.isBedrock(copy, x + i, z));
  }
});

test('moving between sectors and evicting them never changes terrain, even at negative coordinates', () => {
  const a = World.createTerrain(seed), b = World.createTerrain(seed);
  const route = [];
  for (let x = 100 - Atlas.SIZE / 2; x < Atlas.SIZE / 2; x += 125) {
    for (let z = 100 - Atlas.SIZE / 2; z < Atlas.SIZE / 2; z += 125) route.push([x,z]);
  }
  const heights = route.map(([x,z]) => World.duneHeight(a, x, z));
  assert.equal(a.atlas.sectors.size, 192);
  for (let i = route.length - 1; i >= 0; i--) {
    const [x,z] = route[i];
    assert.equal(World.duneHeight(b, x, z), heights[i]);
    assert.equal(World.duneHeight(a, x, z), heights[i]);
  }
  assert.ok(b.atlas.sectors.size <= 192);
});

test('region transitions, including the original race boundary, have no height jump', () => {
  const terrain = World.createTerrain(seed);
  const h = (x,z) => World.duneHeight(terrain, x, z);
  for (let x = -Atlas.SIZE / 2; x <= Atlas.SIZE / 2; x += Atlas.STEP) {
    for (let z = -Atlas.SIZE / 2; z <= Atlas.SIZE / 2; z += 53) {
      assert.ok(Math.abs(h(x-0.001,z) - h(x+0.001,z)) < 0.025);
      assert.ok(Math.abs(h(z,x-0.001) - h(z,x+0.001)) < 0.025);
    }
  }
});

test('painting changes the ground, round trips through a link, and leaves the race intact', () => {
  const t = World.createTerrain(seed);
  const starter = World.initialNodes(seed, t).slice(0, World.CONFIG.frontierStart);
  const basin = World.duneHeight(t, -700,-700);
  const original = World.duneHeight(t, 3275,2700);
  Atlas.paint(t.atlas, 3275,2700,3);
  Atlas.paint(t.atlas, -700,-700,2);
  const saved = t.atlas.cells.join('');
  const replay = World.createTerrain(seed, undefined, saved);
  assert.equal(World.duneHeight(replay, -700,-700), basin);
  assert.equal(World.duneHeight(replay, 3275,2700), World.duneHeight(t, 3275,2700));
  assert.ok(original - World.duneHeight(replay, 3275,2700) > 50);
  assert.deepEqual(World.initialNodes(seed, replay).slice(0, starter.length), starter);
  assert.equal(World.duneHeight(World.createTerrain(seed, undefined, 'x'.repeat(saved.length)),3275,2700), original);
  const covered = World.createTerrain(seed, undefined, '2'.repeat(saved.length));
  assert.equal(World.initialNodes(seed, covered).length, World.CONFIG.spiceNodeCount);
  assert.equal(World.duneHeight(covered,-700,-700), basin);
});

test('outer fields spawn and replenish on open sand away from the race', () => {
  for (let k = 0; k < 32; k++) {
    const terrain = World.createTerrain(k);
    const nodes = World.initialNodes(k, terrain);
    for (const node of nodes.slice(World.CONFIG.frontierStart, -1)) {
      for (const pos of [node, World.spicePosition(k, node.id, 1, node.type, nodes, terrain)]) {
        assert.ok(Math.max(Math.abs(pos.x), Math.abs(pos.z)) > Atlas.CORE / 2);
        assert.equal(Math.max(Math.abs(pos.x), Math.abs(pos.z)) > 4000, node.id >= World.CONFIG.outerStart);
        assert.equal(World.isBedrock(terrain, pos.x, pos.z), false);
      }
    }
  }
});
