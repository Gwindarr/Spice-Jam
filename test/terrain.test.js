const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const World = require('../world');

test('dunes leave both starting platforms level and clear on different seeds', () => {
  for (const seed of [0xabcdef, 0x758d98, ...Array.from({length: 100}, (_, i) => i)]) {
    const terrain = World.createTerrain(seed);
    for (const base of terrain.rockPatches.slice(0, 2)) {
      const top = World.duneHeight(terrain, base.x, base.z) + base.rise;
      for (let i = 0; i < 48; i++) {
        const r = base.plateauRadius - 0.001;
        const angle = i * Math.PI / 24;
        const x = base.x + r * Math.cos(angle);
        const z = base.z + r * Math.sin(angle);
        assert.equal(World.groundHeight(terrain, x, z), top, 'seed ' + seed);
      }
    }
  }
});

test('every interior grid edge has a matching neighbour across detail levels', async () => {
  // The browser modules are ES modules in a CommonJS package. This one is self-contained.
  const source = readFileSync(require.resolve('../client/dune-grid.js'));
  const { duneTiles, duneIndices } = await import('data:text/javascript;base64,' + source.toString('base64'));
  const segments = 4;
  const steps = [0.5, 1, 2, 4, 8, 16, 32];
  for (const [x, z] of [[0, 0], [-0.1, -0.1], [73, -21], [-700, 700]]) {
    const boundary = new Set();
    let area = 0;
    for (const tile of duneTiles(x, z, steps, segments)) {
      const index = duneIndices(segments, tile.edges);
      const point = i => [tile.x + tile.step * (i % (segments + 1)), tile.z + tile.step * Math.floor(i / (segments + 1))];
      for (let i = 0; i < index.length; i += 3) {
        const [a, b, c] = index.subarray(i, i + 3);
        if (a === b || b === c || c === a) continue;
        const [p, q, r] = [point(a), point(b), point(c)];
        const twiceArea = (q[1]-p[1]) * (r[0]-p[0]) - (q[0]-p[0]) * (r[1]-p[1]);
        assert.ok(twiceArea > 0, 'no slivers or flipped triangles');
        area += twiceArea / 2;
        for (const [u, v] of [[p,q], [q,r], [r,p]]) {
          if (!boundary.delete(v + '/' + u)) boundary.add(u + '/' + v);
        }
      }
    }
    assert.equal(area, (6 * segments * steps.at(-1)) ** 2);
    assert.equal(boundary.size, 4 * 6 * segments, 'only the outer perimeter may remain');
  }
});
