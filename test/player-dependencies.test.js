const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('player modules receive dependencies without importing the client entry point', () => {
  const player = path.join(__dirname, '../client/player');
  const entry = path.resolve(player, '../main.js');
  for (const file of fs.readdirSync(player, { recursive: true })) {
    if (!file.endsWith('.js')) continue;
    const source = fs.readFileSync(path.join(player, file), 'utf8');
    for (const [, url] of source.matchAll(/\b(?:from\s*|import\s*\(?\s*)['"]([^'"]+)['"]/g)) {
      const resolved = path.resolve(player, path.dirname(file), url.split(/[?#]/)[0]);
      assert.ok(resolved !== entry && url !== '/client/main.js', file + ' imports ' + url);
    }
  }
});
