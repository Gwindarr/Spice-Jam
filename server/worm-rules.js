// Rules for several worms that need no server: home ranges, sizes, how tightly a worm turns,
// and what happens when two worms come together. Everything here takes plain data.
const { mulberry32 } = require('../shared/world');

// Home ranges. One worm has the whole map. More split the core into a grid (two = halves,
// four = quadrants); a short last row is stretched so the core is always fully covered.
function ranges(count, coreSize, worldSize) {
  if (count <= 1) { const h = worldSize / 2; return [{ minX: -h, maxX: h, minZ: -h, maxZ: h }]; }
  const half = coreSize / 2, cols = count === 2 ? 2 : Math.ceil(Math.sqrt(count)), rows = Math.ceil(count / cols);
  const depth = coreSize / rows, out = [];
  for (let row = 0; row < rows; row++) {
    const inRow = row === rows - 1 ? count - cols * (rows - 1) : cols, width = coreSize / inRow;
    for (let col = 0; col < inRow; col++) {
      out.push({ minX: -half + col * width, maxX: -half + (col + 1) * width,
        minZ: -half + row * depth, maxZ: -half + (row + 1) * depth });
    }
  }
  return out;
}

// Which range a point belongs to. Sand beyond the core belongs to the nearest range, so every
// range runs out to the edge of the map.
function rangeAt(list, x, z) {
  if (list.length === 1) return 0;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const r of list) { minX = Math.min(minX, r.minX); maxX = Math.max(maxX, r.maxX); minZ = Math.min(minZ, r.minZ); maxZ = Math.max(maxZ, r.maxZ); }
  const cx = Math.min(maxX - 1e-6, Math.max(minX, x)), cz = Math.min(maxZ - 1e-6, Math.max(minZ, z));
  return list.findIndex(r => cx >= r.minX && cx < r.maxX && cz >= r.minZ && cz < r.maxZ);
}

// Only the closest shared edge carries sound. At a junction the X edge
// wins ties, so a single lure never summons all four quadrants.
function hears(list, id, x, z, overlap) {
  const home = rangeAt(list, x, z);
  if (home === id) return true;
  const r = list[home];
  let nearest = Infinity, neighbor = -1;
  function across(distance, px, pz) {
    if (distance < 0 || distance > overlap || distance >= nearest) return;
    const other = rangeAt(list, px, pz);
    if (other === home) return;
    nearest = distance;
    neighbor = other;
  }
  across(x - r.minX, r.minX - 1e-6, z);
  across(r.maxX - x, r.maxX, z);
  across(z - r.minZ, x, r.minZ - 1e-6);
  across(r.maxZ - z, x, r.maxZ);
  return neighbor === id;
}

function clampToRange(range, x, z, inset = 0) {
  return { x: Math.min(range.maxX - inset, Math.max(range.minX + inset, x)),
    z: Math.min(range.maxZ - inset, Math.max(range.minZ + inset, z)) };
}

// The first worm is always the standard size; the rest are fixed by the map seed.
function size(seed, id, tuning) {
  if (!id) return 1;
  const r = mulberry32(((seed >>> 0) ^ Math.imul(id, 0x9e3779b1)) >>> 0)();
  return Math.round((tuning.wormSizeMin + r * (tuning.wormSizeMax - tuning.wormSizeMin)) * 1000) / 1000;
}

// A small worm turns tighter than a big one. Size 1 is unchanged.
const turnScale = (wormSize, tuning) => Math.pow(wormSize, -tuning.wormTurnSizePower);

// Degrees between two headings given as atan2(vx, vz).
function headingDiff(a, b) {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) * 180 / Math.PI;
}

// How two worms stand to each other. Each is { head: {x,z}, heading, trail: [{x,z}], radius }.
// kind: 'none', 'parallel' (running alongside without touching: tolerated), 'glance' (bodies
// touch) or 'headon' (heads meet with the worms facing each other).
// normal points from b to a at the closest point; push says how far each head must move
// along it (a forwards, b backwards) so the bodies no longer overlap.
function contact(a, b, tuning) {
  let best = Infinity, normal = { x: 1, z: 0 }, aHead = false, bHead = false;
  const test = (head, points, headIsA) => {
    points.forEach((p, i) => {
      const d = Math.hypot(head.x - p.x, head.z - p.z);
      if (d >= best) return;
      best = d;
      const n = d > 1e-6 ? { x: (head.x - p.x) / d, z: (head.z - p.z) / d } : { x: 1, z: 0 };
      normal = headIsA ? n : { x: -n.x, z: -n.z };
      aHead = headIsA;
      bHead = headIsA ? i === 0 : true;
    });
  };
  test(a.head, [b.head, ...b.trail], true);
  test(b.head, a.trail, false);
  const reach = a.radius + b.radius, gap = best - reach, angle = headingDiff(a.heading, b.heading);
  const heads = Math.hypot(a.head.x - b.head.x, a.head.z - b.head.z) - reach;
  let kind = 'none';
  if (gap > 0) { if (angle <= tuning.wormParallelAngle && gap <= tuning.wormParallelReach) kind = 'parallel'; }
  else kind = angle >= tuning.wormHeadonAngle && heads <= tuning.wormBodySpacing ? 'headon' : 'glance';
  const overlap = Math.max(0, -gap);
  // A head pushes off a body. Two heads share the push, the smaller worm giving way more.
  const wa = a.radius * a.radius, wb = b.radius * b.radius;
  const push = aHead && bHead ? { a: overlap * wb / (wa + wb), b: overlap * wa / (wa + wb) }
    : aHead ? { a: overlap, b: 0 } : { a: 0, b: overlap };
  return { kind, gap, angle, normal, push };
}

// The smaller worm suffers more: (other size / own size) ^ power, kept within half to double.
const severity = (own, other, tuning) =>
  Math.min(2, Math.max(0.5, Math.pow(other / own, tuning.wormContactSizePower)));

// What a contact does to each worm: seconds without steering, energy lost by a ridden worm,
// how far it is thrown back and the share of its speed it keeps.
function outcome(kind, sizeA, sizeB, tuning) {
  const one = (own, other) => {
    const s = severity(own, other, tuning);
    if (kind === 'glance') return { stun: tuning.wormGlanceStun * s, energy: 0, recoil: 0, speedKeep: 1 };
    if (kind === 'headon') return { stun: tuning.wormHeadonStun * s, energy: tuning.wormHeadonEnergyLoss * s,
      recoil: tuning.wormHeadonRecoil * s, speedKeep: Math.min(1, tuning.wormHeadonSpeedKeep / s) };
    return { stun: 0, energy: 0, recoil: 0, speedKeep: 1 };
  };
  return { a: one(sizeA, sizeB), b: one(sizeB, sizeA) };
}

// A ridden worm shies from a head-on meeting. Returns radians to add to the driver's yaw
// (camera convention: forward is (-sin, -cos)); the driver can steer against it.
function headonVeer(a, b, tuning) {
  if (headingDiff(a.heading, b.heading) < tuning.wormHeadonAngle) return 0;
  const fx = Math.sin(a.heading), fz = Math.cos(a.heading);
  const tx = b.head.x - a.head.x, tz = b.head.z - a.head.z, d = Math.hypot(tx, tz);
  if (d >= tuning.wormAvoidDistance || fx * tx + fz * tz <= 0) return 0;
  const cross = fx * tz - fz * tx;
  return (cross < 0 ? -1 : 1) * tuning.wormHeadonVeer * (1 - d / tuning.wormAvoidDistance);
}

module.exports = { ranges, rangeAt, hears, clampToRange, size, turnScale, headingDiff, contact, severity, outcome, headonVeer };
