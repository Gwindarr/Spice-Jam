const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

for (const system of ['player', 'worms', 'weapons', 'audio']) test(system + ' modules do not import the client entry point', () => {
  const root = path.join(__dirname, '../client', system);
  const entry = path.resolve(root, '../main.js');
  for (const file of fs.readdirSync(root, { recursive: true })) {
    if (!file.endsWith('.js')) continue;
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    for (const [, url] of source.matchAll(/\b(?:from\s*|import\s*\(?\s*)['"]([^'"]+)['"]/g)) {
      const resolved = path.resolve(root, path.dirname(file), url.split(/[?#]/)[0]);
      assert.ok(resolved !== entry && url !== '/client/main.js', file + ' imports ' + url);
    }
  }
});

test('world collision does not import the client entry point', () => {
  const source = fs.readFileSync(path.join(__dirname, '../client/world/collision.js'), 'utf8');
  assert.doesNotMatch(source, /['"](?:\.\.\/|\/client\/)main\.js['"]/);
});
