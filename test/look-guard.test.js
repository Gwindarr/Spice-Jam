const test = require('node:test');
const assert = require('node:assert/strict');

test('a single huge mouse reading is dropped, and a real flick is kept', async () => {
  // The client files are ES modules in a CommonJS package, so load the source directly.
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '../client/player/look-guard.js'), 'utf8');
  const { createLookFilter } = await import('data:text/javascript,' + encodeURIComponent(source));
  let spike = createLookFilter();
  // Aiming steadily, then a click reports a false jump down the screen.
  for (let t = 0; t < 10; t++) assert.equal(spike(3, -2, t * 16), false);
  assert.equal(spike(0, 900, 176), true);
  assert.equal(spike(4, 1, 192), false, 'aim carries on from where it was');
  // From rest, the same.
  assert.equal(spike(-600, 20, 1000), true);
  // A fast flick builds up over several readings and all of it counts.
  spike = createLookFilter();
  for (const [i, dx] of [20, 70, 160, 260, 300, 180, 60].entries()) assert.equal(spike(dx, 0, 2000 + i * 16), false, `reading ${dx}`);
  // Quick but ordinary movement from rest is kept.
  assert.equal(createLookFilter()(120, 60, 0), false);
});
