// Produce one runtime-only package from a clean commit descended from the API release.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
process.chdir(path.resolve(__dirname, '..'));
const git = (...args) => execFileSync('git', args, { maxBuffer: 100 * 1024 * 1024 });
const text = (...args) => git(...args).toString().trim();
const active = process.argv[2];
if (!/^[a-f0-9]{7,40}$/.test(active || '')) throw new Error('Supply the active API commit as the first argument.');
if (text('status', '--porcelain')) throw new Error('Commit or set aside local changes before packaging.');
const base = text('rev-parse', '--verify', active + '^{commit}');
const head = text('rev-parse', 'HEAD');
git('merge-base', '--is-ancestor', base, head);
const runtime = ['index.html', 'server.js', 'server', 'shared', 'package.json', 'package-lock.json', 'client', 'vendor', 'assets'];
// Earlier releases stored the server and shared modules at the project root.
const legacy = ['game-rules.js', 'world.js', 'city-collision.js', 'vehicles.js', 'raptor-weapons.js',
  'tuning.js', 'harvester.js', 'worms.js', 'worm-rules.js', 'race.js', 'storm.js', 'static-files.js'];
const dir = path.resolve('review', 'release-' + head.slice(0, 12));
fs.mkdirSync(dir, { recursive: true });
const file = name => path.join(dir, name);
fs.writeFileSync(file('REVISION'), head + '\n');
fs.writeFileSync(file('BASE'), base + '\n');
for (const [rev, out] of [[base, 'base.sha256'], [head, 'release.sha256']]) {
  const paths = out === 'base.sha256' ? [...runtime, ...legacy] : runtime;
  const files = text('ls-tree', '-r', '--name-only', rev, '--', ...paths).split('\n');
  const lines = files.map(f => createHash('sha256').update(git('show', rev + ':' + f)).digest('hex') + '  ' + f);
  fs.writeFileSync(file(out), lines.join('\n') + '\n');
}
git('archive', '--format=tar.gz', '--output=' + file('api.tar.gz'), '--add-file=' + file('REVISION'), head, '--', ...runtime);
console.log('API candidate', head, 'includes', base, 'in', dir);
