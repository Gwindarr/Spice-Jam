// Server queries against the same solid triangles the page uses for Arrakeen.
// Index in the horizontal plane so flights elsewhere never scan the city.
const World = require('./world');
const createCityKit = require('./client/world/arrakis/city-kit');
const layout = require('./client/world/arrakis/arrakeen');

const CELL = 24;
const cells = new Map();
const key = (x, z) => x * 1024 + z;
const tile = n => Math.floor(n / CELL);

function build(city) {
  const kit = createCityKit();
  layout(kit, World);
  const v = kit.solid;
  for (let i = 0; i < v.length; i += 9) {
    const x = v[i], y = v[i + 1], z = v[i + 2];
    const triangle = {
      x: city.x + x, y: city.y + y, z: city.z + z,
      ax: v[i + 3] - x, ay: v[i + 4] - y, az: v[i + 5] - z,
      bx: v[i + 6] - x, by: v[i + 7] - y, bz: v[i + 8] - z,
    };
    const x0 = tile(city.x + Math.min(x, v[i + 3], v[i + 6]));
    const x1 = tile(city.x + Math.max(x, v[i + 3], v[i + 6]));
    const z0 = tile(city.z + Math.min(z, v[i + 5], v[i + 8]));
    const z1 = tile(city.z + Math.max(z, v[i + 5], v[i + 8]));
    for (let u = x0; u <= x1; u++) for (let w = z0; w <= z1; w++) {
      const k = key(u, w);
      if (!cells.has(k)) cells.set(k, { faces: [], height: 0 });
      const cell = cells.get(k);
      cell.faces.push(triangle);
      cell.height = Math.max(cell.height, y, v[i + 4], v[i + 7]);
    }
  }
}

function height(city, at) {
  if (!city) return 0;
  if (!cells.size) build(city);
  return cells.get(key(tile(at.x), tile(at.z)))?.height || 0;
}

// Two-sided ray / triangle test. Return the nearest distance along the unit ray.
function hit(city, origin, d, length) {
  if (!city || length <= 0) return null;
  const endX = origin.x + d.x * length, endZ = origin.z + d.z * length;
  if (Math.max(origin.x, endX) < city.x - city.halfX || Math.min(origin.x, endX) > city.x + city.halfX ||
      Math.max(origin.z, endZ) < city.z - city.halfZ || Math.min(origin.z, endZ) > city.z + city.halfZ) return null;
  if (!cells.size) build(city);
  let nearest = null;
  const x0 = tile(Math.min(origin.x, endX)), x1 = tile(Math.max(origin.x, endX));
  const z0 = tile(Math.min(origin.z, endZ)), z1 = tile(Math.max(origin.z, endZ));
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
    const cell = cells.get(key(x, z));
    if (!cell || Math.min(origin.y, origin.y + d.y * length) > city.y + cell.height) continue;
    for (const f of cell.faces) {
      const px = d.y * f.bz - d.z * f.by, py = d.z * f.bx - d.x * f.bz, pz = d.x * f.by - d.y * f.bx;
      const det = f.ax * px + f.ay * py + f.az * pz;
      if (Math.abs(det) < 1e-8) continue;
      const tx = origin.x - f.x, ty = origin.y - f.y, tz = origin.z - f.z;
      const u = (tx * px + ty * py + tz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = ty * f.az - tz * f.ay, qy = tz * f.ax - tx * f.az, qz = tx * f.ay - ty * f.ax;
      const v = (d.x * qx + d.y * qy + d.z * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const s = (f.bx * qx + f.by * qy + f.bz * qz) / det;
      if (s > 0.01 && s < (nearest ?? length)) nearest = s;
    }
  }
  return nearest;
}
module.exports = { hit, height };
