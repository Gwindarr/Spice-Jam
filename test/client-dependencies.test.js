const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const combat = ['shield.js', 'targets.js', 'blast.js'];
for (const system of ['player', 'worms', 'weapons', ...combat]) test(system + ' does not import the client entry point', () => {
  const single = system.endsWith('.js');
  const root = single ? path.join(__dirname, '../client') : path.join(__dirname, '../client', system);
  const entry = path.join(__dirname, '../client/main.js');
  for (const file of single ? [system] : fs.readdirSync(root, { recursive: true })) {
    if (!file.endsWith('.js')) continue;
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    for (const [, url] of source.matchAll(/\b(?:from\s*|import\s*\(?\s*)['"]([^'"]+)['"]/g)) {
      const resolved = path.resolve(root, path.dirname(file), url.split(/[?#]/)[0]);
      assert.ok(resolved !== entry && url !== '/client/main.js', file + ' imports ' + url);
    }
  }
});
