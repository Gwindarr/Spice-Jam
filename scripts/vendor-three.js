// Keep the dev server and static deployment on the same offline ES modules.
// The production install omits devDependencies, so commit the generated files.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const files = {
  'three/LICENSE': 'three/LICENSE',
  'three/three.module.js': 'three/build/three.module.js',
  'three/three.core.js': 'three/build/three.core.js',
  'three/addons/controls/PointerLockControls.js': 'three/examples/jsm/controls/PointerLockControls.js',
  'three/addons/math/Capsule.js': 'three/examples/jsm/math/Capsule.js',
  'three/addons/utils/BufferGeometryUtils.js': 'three/examples/jsm/utils/BufferGeometryUtils.js',
  'three-mesh-bvh/LICENSE': 'three-mesh-bvh/LICENSE',
  'three-mesh-bvh/index.module.js': 'three-mesh-bvh/build/index.module.js',
};

for (const [target, source] of Object.entries(files)) {
  const output = path.join(root, 'vendor', target);
  const contents = fs.readFileSync(path.join(root, 'node_modules', source), 'utf8')
    .replace(/^\/\/# sourceMappingURL=.*\n?$/m, '');
  if (process.argv.includes('--check')) {
    if (!fs.existsSync(output) || fs.readFileSync(output, 'utf8') !== contents) {
      console.error(`vendor/${target} is out of sync. Run npm run vendor:three.`);
      process.exitCode = 1;
    }
    continue;
  }
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, contents);
}
