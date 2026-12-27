const test = require('node:test');
const assert = require('node:assert/strict');
const World = require('../world');
const { Atlas } = World;
const seed = 0xabcdef;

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

test('moving between sectors and evicting them never changes terrain, even at negative coordinates', () => {
  const a = World.createTerrain(seed), b = World.createTerrain(seed);
  const route = [];
  for (let x = -3900; x < 4000; x += 125) {
    for (let z = -3900; z < 4000; z += 125) route.push([x,z]);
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
  for (let x = -3750; x <= 3750; x += Atlas.STEP) {
    for (let z = -4000; z <= 4000; z += 53) {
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
        assert.equal(World.isBedrock(terrain, pos.x, pos.z), false);
      }
    }
  }
});
