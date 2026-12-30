// Spice Jam Dragonfly Thopter (newer-model 4-wing armored Dune dragonfly ornithopter).
// Zero-dependency ES module for Three.js: createDragonflyThopter(THREE, options).

const PRESETS = {
  glide:  { fold: 0,    sweep: 0.06, freq: 12.0, amp: 0.25, dihedral: 0.14, jet: 0, pitch: -0.02, bob: 0.12, alt: 15, gear: 0 },
  jet:    { fold: 0.72, sweep: 1.02, freq: 26.0, amp: 0.028, dihedral: -0.03, jet: 1, pitch: -0.06, bob: 0.03, alt: 11, gear: 0 },
  hover:  { fold: 0,    sweep: 0.0,  freq: 18.0, amp: 0.45, dihedral: 0.18, jet: 0, pitch: 0.0,   bob: 0.012, alt: 6.5, gear: 0 },
  landed: { fold: 1,    sweep: 1.24, freq: 0.0,  amp: 0.0,  dihedral: 0.08, jet: 0, pitch: 0.0,   bob: 0.0,  alt: 1.58, gear: 1 },
};

const GEAR_Y = -1.58;
const NOZZLE_Z = -1.42;
const NOZZLE_X = 0.62;
const NOZZLE_Y = -0.08;

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => mul(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));
const mix = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const lin = (c) => [Math.pow(c[0], 2.2), Math.pow(c[1], 2.2), Math.pow(c[2], 2.2)];

// Armored Arrakis dragonfly carapace palette: dark metallic-olive/charcoal chitin, weathered sand-bronze trim
const CARAPACE   = [0.24, 0.25, 0.22];
const CARAPACE_L = [0.34, 0.34, 0.28];
const CARAPACE_D = [0.14, 0.15, 0.14];
const CHITIN_RIB = [0.18, 0.19, 0.18];
const TITANIUM   = [0.46, 0.45, 0.42];
const BRONZE     = [0.48, 0.38, 0.26];
const SAND_DUST  = [0.54, 0.45, 0.33];
const GUNMETAL   = [0.12, 0.13, 0.14];
const AMBER_EYE  = [1.0,  0.64, 0.20];
const BLADE_SPAR = [0.25, 0.26, 0.25];
const BLADE_RIB  = [0.42, 0.40, 0.36];
const BLADE_WEB  = [0.17, 0.18, 0.18];
const SCOUT = { shell: [0.96, 0.94, 0.85], stripe: [0.08, 0.48, 0.62], lamp: [0.32, 0.94, 1.0] };
const PATROL = { shell: [0.18, 0.17, 0.19], stripe: [0.98, 0.13, 0.07], lamp: [1, 0.14, 0.05] };
const OCHRE       = [0.91, 0.33, 0.07];

const soup = () => ({ pos: [], nrm: [], col: [], kind: [] });

function tri(s, a, b, c, col, kind = 0, inside = null) {
  let n = cross(sub(b, a), sub(c, a));
  if (Math.hypot(n[0], n[1], n[2]) < 1e-9) return;
  if (inside && dot(n, sub(a, inside)) < 0) {
    const t = b; b = c; c = t;
    n = mul(n, -1);
  }
  n = norm(n);
  for (const p of [a, b, c]) {
    s.pos.push(p[0], p[1], p[2]);
    s.nrm.push(n[0], n[1], n[2]);
    s.col.push(col[0], col[1], col[2]);
    s.kind.push(kind);
  }
}

const quad = (s, a, b, c, d, col, kind = 0, inside = null) => {
  tri(s, a, b, c, col, kind, inside);
  tri(s, a, c, d, col, kind, inside);
};

function box(s, c, w, h, l, col, kind = 0) {
  const p = (x, y, z) => [c[0] + x * w * 0.5, c[1] + y * h * 0.5, c[2] + z * l * 0.5];
  quad(s, p(-1, 1, -1), p(1, 1, -1), p(1, 1, 1), p(-1, 1, 1), col, kind, c);
  quad(s, p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1), col, kind, c);
  quad(s, p(1, -1, -1), p(1, 1, -1), p(1, 1, 1), p(1, -1, 1), col, kind, c);
  quad(s, p(-1, -1, -1), p(-1, 1, -1), p(-1, 1, 1), p(-1, -1, 1), col, kind, c);
  quad(s, p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1), col, kind, c);
  quad(s, p(-1, -1, -1), p(1, -1, -1), p(1, 1, -1), p(-1, 1, -1), col, kind, c);
}

function tube(s, a, b, r0, r1, seg, col, kind = 0, caps = true) {
  const d = norm(sub(b, a));
  const u = norm(cross(Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], d));
  const v = cross(d, u);
  const mid = lerp3(a, b, 0.5);
  const ring = (c, r, i) => {
    const t = (i / seg) * Math.PI * 2;
    return add(c, add(mul(u, Math.cos(t) * r), mul(v, Math.sin(t) * r)));
  };
  for (let i = 0; i < seg; i++) {
    quad(s, ring(a, r0, i), ring(a, r0, i + 1), ring(b, r1, i + 1), ring(b, r1, i), col, kind, mid);
    if (caps) {
      tri(s, a, ring(a, r0, i), ring(a, r0, i + 1), col, kind, mid);
      tri(s, b, ring(b, r1, i), ring(b, r1, i + 1), col, kind, mid);
    }
  }
}

function fin(s, a, b, c, d, th, col, kind = 0) {
  const n = mul(norm(cross(sub(b, a), sub(c, a))), th * 0.5);
  const mid = mul(add(add(a, b), add(c, d)), 0.25);
  const p = [a, b, d, c].map((v) => add(v, n));
  const q = [a, b, d, c].map((v) => sub(v, n));
  quad(s, p[0], p[1], p[2], p[3], col, kind, mid);
  quad(s, q[0], q[1], q[2], q[3], col, kind, mid);
  for (let i = 0; i < 4; i++) {
    quad(s, p[i], p[(i + 1) % 4], q[(i + 1) % 4], q[i], col, kind, mid);
  }
}

// Loft 10-point organic-faceted insectoid cross-sections along Z
function loftRing(s, sections, kind = 0) {
  for (let i = 0; i < sections.length - 1; i++) {
    const A = sections[i], B = sections[i + 1];
    const center = [0, (A.cy + B.cy) * 0.5, (A.z + B.z) * 0.5];
    const n = A.pts.length;
    for (let j = 0; j < n; j++) {
      const j1 = (j + 1) % n;
      const a0 = [A.pts[j][0], A.pts[j][1], A.z];
      const a1 = [A.pts[j1][0], A.pts[j1][1], A.z];
      const b1 = [B.pts[j1][0], B.pts[j1][1], B.z];
      const b0 = [B.pts[j][0], B.pts[j][1], B.z];
      const col = (A.faceCols && A.faceCols[j]) || A.col;
      quad(s, a0, a1, b1, b0, col, kind, center);
    }
  }
  const cap = (sec, dir) => {
    const c = [0, sec.cy, sec.z];
    const inside = [0, sec.cy, sec.z + dir * 0.5];
    for (let j = 0; j < sec.pts.length; j++) {
      const j1 = (j + 1) % sec.pts.length;
      tri(s, c, [sec.pts[j][0], sec.pts[j][1], sec.z], [sec.pts[j1][0], sec.pts[j1][1], sec.z], sec.col, kind, inside);
    }
  };
  cap(sections[0], -1);
  cap(sections[sections.length - 1], 1);
}

// Rounded-faceted carapace ring (10 vertices, wider than tall for predatory insectoid stance)
function carapaceRing(rx, yTop, yShoulder, yMid, yBelly, yKeel) {
  return [
    [0,          yTop],
    [ rx * 0.55, yShoulder],
    [ rx,        yMid],
    [ rx * 0.86, yBelly],
    [ rx * 0.42, yKeel],
    [0,          yKeel - 0.04],
    [-rx * 0.42, yKeel],
    [-rx * 0.86, yBelly],
    [-rx,        yMid],
    [-rx * 0.55, yShoulder],
  ];
}

// The two-bay cabin runs from the windshield back to the engines. The raised
// roof and the recessed windows share the rigid mesh used for footing.
function buildCabin(solid) {
  const shell = [CARAPACE_L, BRONZE, CARAPACE, GUNMETAL, CARAPACE_D];
  const sections = [
    // z, width from centre, roof height
    [2.18, 0.89, 0.54],
    [1.57, 1.12, 1.04],
    [1.26, 1.13, 1.09],
    [-0.56, 1.08, 1.06],
    [-0.82, 1.04, 1.00],
    [-1.52, 0.70, 0.59],
    [-1.91, 0.46, 0.38],
  ];
  loftRing(solid, sections.map(([z, w, h], i) => {
    const paint = i === 1 || i === 3 ? [OCHRE, OCHRE, OCHRE, BRONZE, CARAPACE_D] : shell;
    return { z, cy: h * 0.52, col: CARAPACE_D, faceCols: [...paint, ...paint.slice().reverse()],
      pts: carapaceRing(w, h, h - 0.04, h * 0.62, 0.22, 0.05) };
  }));
  // Side windows, roof rails and aft intake.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const z = 1.14 - i * 0.83;
      const pane = (along, outer) => {
        const t = (1.26 - along) / 1.82;
        const w = mix(1.13, 1.08, t), h = mix(1.09, 1.06, t);
        return [side * w * (outer ? 0.97 : 0.59), h * (outer ? 0.66 : 0.94) + 0.012, along];
      };
      quad(solid, pane(z, 0), pane(z, 1), pane(z - 0.7, 1), pane(z - 0.7, 0),
        [0.095, 0.13, 0.14], 0, [0, 0.4, z]);
    }
    tube(solid, [side * 0.58, 1.065, 1.38], [side * 0.56, 1.025, -0.69], 0.038, 0.038, 6, TITANIUM);
    box(solid, [side * 0.32, 1.075, 0.36], 0.44, 0.035, 1.33, CARAPACE);
  }
  for (let i = 0; i < 4; i++) box(solid, [0, 0.96 - i * 0.087, -0.94 - i * 0.15], 1.06 - 0.08 * i, 0.065, 0.12, GUNMETAL);
}

function buildHull(solo, paint) {
  const solid = soup();
  const glass = soup();
  const lens = solo ? paint.lamp : AMBER_EYE;

  // 1. LOW, WIDE, FORWARD-HUNCHED ARMORED THORAX CARAPACE (z = +2.35 back to pinched waist z = -1.45)
  // Widest at the wing-root shoulders (rx = 1.38) and low-slung!
  const thorax = [
    // Neck collar behind bulbous compound-eye head
    { z: 2.35, cy: -0.15, col: CARAPACE,
      faceCols: [CARAPACE_L, CARAPACE, CARAPACE_D, SAND_DUST, SAND_DUST, SAND_DUST, SAND_DUST, CARAPACE_D, CARAPACE, CARAPACE_L],
      pts: carapaceRing(1.04, 0.42, 0.30, -0.05, -0.52, -0.74) },
    // Fore-wing armored shoulder crest (broadest, hunched predatory silhouette)
    { z: 1.05, cy: -0.06, col: CARAPACE_L,
      faceCols: [CARAPACE_L, CARAPACE, CARAPACE_D, BRONZE, SAND_DUST, SAND_DUST, BRONZE, CARAPACE_D, CARAPACE, CARAPACE_L],
      pts: carapaceRing(1.38, 0.64, 0.52, 0.06, -0.52, -0.78) },
    // Mid-thorax dorsal ridge between fore & aft wing roots
    { z: -0.15, cy: -0.02, col: CARAPACE,
      faceCols: [CARAPACE_L, CARAPACE, CARAPACE_D, SAND_DUST, SAND_DUST, SAND_DUST, SAND_DUST, CARAPACE_D, CARAPACE, CARAPACE_L],
      pts: carapaceRing(1.26, 0.58, 0.46, 0.04, -0.46, -0.70) },
    // Aft thorax tapering toward insect waist
    { z: -1.10, cy: 0.02, col: CARAPACE_D,
      faceCols: [CARAPACE, CARAPACE_D, CHITIN_RIB, SAND_DUST, SAND_DUST, SAND_DUST, SAND_DUST, CHITIN_RIB, CARAPACE_D, CARAPACE],
      pts: carapaceRing(0.84, 0.42, 0.32, 0.02, -0.34, -0.50) },
    // Pinched insect waist joining thorax to segmented abdomen
    { z: -1.55, cy: 0.06, col: CHITIN_RIB,
      pts: carapaceRing(0.46, 0.28, 0.22, 0.04, -0.16, -0.26) },
  ];
  loftRing(solid, thorax);

  if (solo) {
    // A single tapered spine leaves the paired wing pivots exposed.
    loftRing(solid, [
      { z: 2.20, cy: 0.4, col: paint.shell, pts: carapaceRing(0.79, 0.48, 0.44, 0.33, 0.25, 0.16) },
      { z: 1.14, cy: 0.5, col: paint.shell, pts: carapaceRing(1.04, 0.79, 0.71, 0.55, 0.35, 0.22) },
      { z: -0.34, cy: 0.4, col: paint.stripe, pts: carapaceRing(0.85, 0.69, 0.58, 0.40, 0.20, 0.14) },
      { z: -1.65, cy: 0.2, col: paint.stripe, pts: carapaceRing(0.30, 0.36, 0.32, 0.26, 0.16, 0.07) },
    ]);
    tube(solid, [0, 0.76, 1.22], [0, 0.67, -0.34], 0.16, 0.08, 6, paint.stripe);
  } else buildCabin(solid);
  for (const s of [-1, 1]) {
    // Swept armored shoulder fairings housing the 4 wing roots (NOT a helicopter mast)
    fin(solid,
      [s * 0.65, 0.48,  1.45],
      [s * 1.36, 0.32,  0.95],
      [s * 0.55, 0.44, -0.95],
      [s * 1.24, 0.26, -0.82],
      0.24, solo ? paint.shell : CARAPACE_L);
    // Fore & aft articulated wing-socket armored cuffs
    tube(solid, [s * 0.92, 0.34,  0.62], [s * 1.32, 0.34,  0.62], 0.20, 0.16, 10, TITANIUM);
    tube(solid, [s * 0.84, 0.30, -0.48], [s * 1.22, 0.30, -0.48], 0.18, 0.15, 10, TITANIUM);
    // Rear thorax jet-boost thruster vents tucked cleanly under the pinched waist shoulders
    tube(solid, [s * NOZZLE_X, NOZZLE_Y, -0.78], [s * NOZZLE_X, NOZZLE_Y, NOZZLE_Z], 0.24, 0.19, 10, GUNMETAL);
    tube(solid, [s * NOZZLE_X, NOZZLE_Y, -1.32], [s * NOZZLE_X, NOZZLE_Y, NOZZLE_Z - 0.04], 0.15, 0.14, 8, BRONZE);
  }

  // 2. LOW, WIDE, BULBOUS FACETED DRAGONFLY HEAD & WRAPAROUND COMPOUND-EYE CANOPY (z = +2.15 to +4.35)
  // Lower mandible/chin armored jaw under the wraparound glass
  const headJaw = [
    { z: 2.35, cy: -0.42, col: CARAPACE,
      pts: carapaceRing(0.96, -0.02, -0.08, -0.26, -0.58, -0.74) },
    { z: 3.35, cy: -0.46, col: CARAPACE_L,
      pts: carapaceRing(0.84, -0.14, -0.20, -0.34, -0.58, -0.70) },
    { z: 4.10, cy: -0.42, col: CARAPACE_D,
      pts: carapaceRing(0.42, -0.22, -0.26, -0.36, -0.50, -0.56) },
    { z: 4.42, cy: -0.38, col: GUNMETAL,
      pts: carapaceRing(0.14, -0.28, -0.30, -0.36, -0.44, -0.46) },
  ];
  loftRing(solid, headJaw);

  // Curved armored mandible / cheek intake fairings flanking the dragonfly head
  for (const s of [-1, 1]) {
    fin(solid,
      [s * 0.88, -0.34, 2.25],
      [s * 1.10, -0.28, 2.95],
      [s * 0.72, -0.48, 3.65],
      [s * 0.42, -0.44, 4.18],
      0.16, solo ? paint.shell : CARAPACE_D);
    // Recessed bronze cheek sensors & chin glow optics
    box(solid, [s * 0.56, -0.48, 3.82], 0.16, 0.10, 0.30, BRONZE);
    box(solid, [s * 0.30, -0.46, 4.18], 0.12, 0.06, 0.08, lens, 2);
  }

  // Wide, low-slung faceted compound-eye wraparound glass dome (wider than it is tall!)
  const G = {
    // Back collar ring joining thorax
    bT:  [ 0.00,  0.46, 2.15],
    bUL: [-0.66,  0.34, 2.22], bUR: [ 0.66,  0.34, 2.22],
    bML: [-1.02, -0.04, 2.35], bMR: [ 1.02, -0.04, 2.35],
    // Mid bulbous compound-eye brow (wide!)
    mT:  [ 0.00,  0.34, 3.10],
    mUL: [-0.68,  0.20, 3.15], mUR: [ 0.68,  0.20, 3.15],
    mML: [-0.94, -0.18, 3.25], mMR: [ 0.94, -0.18, 3.25],
    // Forward tapered visor snout
    fT:  [ 0.00,  0.04, 3.92],
    fUL: [-0.44, -0.06, 3.90], fUR: [ 0.44, -0.06, 3.90],
    fML: [-0.52, -0.26, 3.96], fMR: [ 0.52, -0.26, 3.96],
    // Nose tip apex
    tip: [ 0.00, -0.24, 4.38],
  };
  // Narrow single-pilot canopy. Bring both shoulders in around the seat.
  if (solo) for (const point of Object.values(G)) point[0] *= 0.85;
  const eyeCenter = [0, -0.08, 3.05];
  // Upper-back to mid facets
  quad(glass, G.bT,  G.bUR, G.mUR, G.mT,  lens, 0, eyeCenter);
  quad(glass, G.bT,  G.mT,  G.mUL, G.bUL, lens, 0, eyeCenter);
  quad(glass, G.bUR, G.bMR, G.mMR, G.mUR, lens, 0, eyeCenter);
  quad(glass, G.bUL, G.mUL, G.mML, G.bML, lens, 0, eyeCenter);
  // Mid to forward snout facets
  quad(glass, G.mT,  G.mUR, G.fUR, G.fT,  lens, 0, eyeCenter);
  quad(glass, G.mT,  G.fT,  G.fUL, G.mUL, lens, 0, eyeCenter);
  quad(glass, G.mUR, G.mMR, G.fMR, G.fUR, lens, 0, eyeCenter);
  quad(glass, G.mUL, G.fUL, G.fML, G.mML, lens, 0, eyeCenter);
  // Nose cap compound-eye triangles
  tri(glass, G.fT,  G.fUR, G.tip, lens, 0, eyeCenter);
  tri(glass, G.fT,  G.tip, G.fUL, lens, 0, eyeCenter);
  tri(glass, G.fUR, G.fMR, G.tip, lens, 0, eyeCenter);
  tri(glass, G.fUL, G.tip, G.fML, lens, 0, eyeCenter);

  // Dark swept organic-armored compound-eye canopy ribs (swept sleekly back)
  const ribs = [
    [G.tip, G.fT], [G.fT, G.mT], [G.mT, G.bT],
    [G.tip, G.fUR], [G.fUR, G.mUR], [G.mUR, G.bUR],
    [G.tip, G.fUL], [G.fUL, G.mUL], [G.mUL, G.bUL],
    [G.mML, G.mUL], [G.mUL, G.mT], [G.mT, G.mUR], [G.mUR, G.mMR],
    [G.fML, G.fUL], [G.fUL, G.fT], [G.fT, G.fUR], [G.fUR, G.fMR],
    [G.bML, G.bUL], [G.bUL, G.bT], [G.bT, G.bUR], [G.bUR, G.bMR],
  ];
  for (const [a, b] of ribs) tube(solid, a, b, 0.032, 0.032, 6, GUNMETAL);

  // The pilot sits on the centreline. The larger frame takes a removable cabin aft.
  box(solid, [0, 0.02, 2.38], 1.24, 0.44, 0.16, GUNMETAL);
  box(solid, [0, 0.04, 2.66], 0.46, 0.36, 0.14, CARAPACE_D);
  box(solid, [0, -0.06, 3.45], 0.84, 0.10, 0.34, GUNMETAL);
  box(solid, [0,  0.00, 3.48], 0.66, 0.04, 0.12, lens, 2);

  // Short tail on the Solo, long counterweight behind the cabin.
  const segCount = solo ? 4 : 7;
  const zStart = -1.45;
  const zEnd = solo ? -3.95 : -5.65;
  for (let i = 0; i < segCount; i++) {
    const t0 = i / segCount;
    const t1 = (i + 1) / segCount;
    // Slight overlap between consecutive armored chitin rings
    const z0 = mix(zStart, zEnd, t0) + (i > 0 ? 0.12 : 0);
    const z1 = mix(zStart, zEnd, t1) - 0.06;
    // Subtle insectoid arch profile along Y
    const archY = (t) => 0.10 + Math.sin(t * Math.PI * 0.88) * 0.24 - t * 0.18;
    const y0 = archY(t0);
    const y1 = archY(t1);
    // Swells slightly after waist then tapers sleekly to the tail pincer
    const radiusAt = (t) => {
      const swell = 0.50 * Math.pow(1 - t, 0.72) + 0.10 * Math.sin(t * Math.PI);
      return Math.max(0.13, swell);
    };
    const r0 = radiusAt(t0) * 1.08; // flared leading lip of overlapping chitin plate
    const r1 = radiusAt(t1) * 0.90; // tucked trailing edge
    const h0 = r0 * 0.76;
    const h1 = r1 * 0.74;
    const colA = solo ? (i === 2 ? paint.stripe : paint.shell) : (i === 4 ? OCHRE : i % 2 === 0 ? CARAPACE : CARAPACE_L);
    const colB = i % 2 === 0 ? CARAPACE_D : CHITIN_RIB;

    const segLoft = [
      { z: z0, cy: y0, col: colA,
        faceCols: [colA, colA, colB, SAND_DUST, SAND_DUST, SAND_DUST, SAND_DUST, colB, colA, colA],
        pts: carapaceRing(r0, y0 + h0, y0 + h0 * 0.72, y0 + h0 * 0.05, y0 - h0 * 0.62, y0 - h0 * 0.88) },
      { z: z1, cy: y1, col: colB,
        faceCols: [colA, colB, colB, SAND_DUST, SAND_DUST, SAND_DUST, SAND_DUST, colB, colB, colA],
        pts: carapaceRing(r1, y1 + h1, y1 + h1 * 0.72, y1 + h1 * 0.05, y1 - h1 * 0.62, y1 - h1 * 0.88) },
    ];
    loftRing(solid, segLoft);
    // Dark articulated joint collar between chitin segments
    if (i < segCount - 1) {
      tube(solid, [0, y1, z1 + 0.04], [0, y1, z1 - 0.12], r1 * 0.72, r1 * 0.68, 8, GUNMETAL);
    }
  }

  // The Solo's swept vanes cant upward into a V behind the folded wings.
  const tailY = 0.02;
  for (const s of [-1, 1]) {
    if (solo) {
      const root = [s * 0.10, 0.21, -2.60], heel = [s * 0.09, 0.04, zEnd];
      const tip = [s * 1.74, 1.50, -4.70], edge = [s * 1.55, 1.32, -5.10];
      const a = lerp3(root, tip, 0.69), b = lerp3(heel, edge, 0.69);
      fin(solid, root, heel, a, b, 0.095, paint.shell);
      fin(solid, a, b, tip, edge, 0.095, paint.stripe);
      tube(solid, root, tip, 0.064, 0.025, 6, TITANIUM);
      tube(solid, tip, edge, 0.036, 0.026, 5, paint.lamp, 2);
      continue;
    }
    const tip = [s * 1.18, tailY + 0.10, -5.78];
    // Outer horizontal flared dragonfly rudder vane
    fin(solid,
      [s * 0.10, tailY + 0.04, -5.05],
      [s * 0.08, tailY + 0.03, -5.65],
      tip,
      [s * 0.92, tailY + 0.06, -6.28],
      0.055, CARAPACE_L);
    // Titanium leading rib on horizontal vane
    tube(solid, [s * 0.10, tailY + 0.05, -5.05], tip, 0.030, 0.016, 6, TITANIUM);
    // Inner forked insect tail pincer (cerci)
    tube(solid, [s * 0.07, tailY, -5.58], [s * 0.28, tailY - 0.03, -6.18], 0.045, 0.016, 6, GUNMETAL);
  }

  return { solid, glass };
}

// Build one articulated insectoid landing leg (hip at local [0,0,0], footpad resting cleanly on GEAR_Y when deployed).
// side = -1 (left) or +1 (right); fore = true (angles forward-outward) or false (angles backward-outward).
function buildLegGeometry(THREE, side, hip, knee, ankle, footCenter) {
  const s = soup();
  // Convert world-body coords to local hip-relative coords so pivoting at hip tucks cleanly into belly!
  const L = (p) => sub(p, hip);
  const h = [0, 0, 0];
  const k = L(knee);
  const a = L(ankle);
  const f = L(footCenter);

  // Hip gimbal ball & armored femur fairing (angles outward & slightly up to insect knee!)
  tube(s, h, k, 0.11, 0.085, 8, CARAPACE_D);
  // Armored dorsal plate on femur
  const femMid = lerp3(h, k, 0.5);
  box(s, [femMid[0], femMid[1] + 0.05, femMid[2]], 0.16, 0.12, 0.22, CARAPACE_L);

  // Prominent bent insectoid knee actuator drum
  tube(s, [k[0], k[1], k[2] - 0.11], [k[0], k[1], k[2] + 0.11], 0.11, 0.11, 8, TITANIUM);

  // Tapered lower tibia strut angling cleanly down & outward to ankle
  tube(s, k, a, 0.075, 0.052, 8, CARAPACE);
  // Hydraulic damper piston parallel to tibia
  const kSub = [k[0] - side * 0.05, k[1] - 0.10, k[2]];
  const aSub = [a[0] - side * 0.04, a[1] + 0.18, a[2]];
  tube(s, kSub, aSub, 0.032, 0.026, 6, BRONZE);

  // Ankle joint & wide flat triangular desert sand footpad resting flush at local y = GEAR_Y - hip[1]
  tube(s, a, [f[0], f[1] + 0.07, f[2]], 0.055, 0.065, 6, TITANIUM);
  const padY = f[1] + 0.04; // bottom of box (h=0.08) sits right at f[1] = GEAR_Y - hip[1]
  box(s, [f[0], padY, f[2]], 0.44, 0.08, 0.52, GUNMETAL);
  // Splayed front/side insect toe pads gripping the sand
  box(s, [f[0] + side * 0.18, padY - 0.005, f[2] + 0.18], 0.18, 0.06, 0.26, SAND_DUST);
  box(s, [f[0] - side * 0.14, padY - 0.005, f[2] - 0.18], 0.18, 0.06, 0.24, SAND_DUST);

  return soupGeometry(THREE, s);
}

// Build one sleek tapered dragonfly composite wing blade extending along +X (side = +1) or -X (side = -1).
function buildWingGeometry(THREE, side, length, chord, solo, paint) {
  const s = soup();
  const segs = 12;
  // Swept, clipped blades on the Solo. The cabin model has a much broader fan.
  const planform = solo
    ? t => 0.48 + 0.78 * Math.sin(Math.sqrt(t) * Math.PI) - 0.37 * t
    : t => 0.36 + 0.72 * Math.sin(Math.pow(t, 0.62) * Math.PI * 0.94);
  const leadingEdge = solo
    ? t => 0.18 - 0.92 * t * t
    : t => 0.16 + Math.sin(t * Math.PI * 0.7) * 0.14 - t * t * 0.24;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const x0 = side * (0.16 + t0 * length);
    const x1 = side * (0.16 + t1 * length);
    const c0 = chord * Math.max(0.10, planform(t0));
    const c1 = chord * Math.max(0.05, planform(t1));
    const leZ0 = leadingEdge(t0);
    const leZ1 = leadingEdge(t1);
    const teZ0 = leZ0 - c0;
    const teZ1 = leZ1 - c1;
    const sparZ0 = leZ0 - c0 * 0.24;
    const sparZ1 = leZ1 - c1 * 0.24;
    const th0 = mix(0.062, 0.012, t0);
    const th1 = mix(0.062, 0.010, t1);
    const mid = [(x0 + x1) * 0.5, 0, (leZ0 + teZ0 + leZ1 + teZ1) * 0.25];

    // Paint both faces so the markings survive the upstroke and the parked fold.
    const band = solo ? (i === 6 || i === 8 ? GUNMETAL : i > 8 ? paint.stripe : paint.shell)
      : i === 8 || i === 9 ? OCHRE : null;
    const webCol = band || (i % 2 === 0 ? BLADE_WEB : CARAPACE);
    quad(s, [x0, th0, leZ0], [x1, th1, leZ1], [x1, th1 * 0.68, sparZ1], [x0, th0 * 0.68, sparZ0], solo ? paint.stripe : BLADE_SPAR, 0, mid);
    quad(s, [x0, -th0, leZ0], [x1, -th1, leZ1], [x1, -th1 * 0.68, sparZ1], [x0, -th0 * 0.68, sparZ0], CARAPACE_D, 0, mid);
    quad(s, [x0, th0, leZ0], [x1, th1, leZ1], [x1, -th1, leZ1], [x0, -th0, leZ0], TITANIUM, 0, mid);

    // Subtle dark-veined composite trailing membrane
    quad(s, [x0, th0 * 0.68, sparZ0], [x1, th1 * 0.68, sparZ1], [x1, 0.004, teZ1], [x0, 0.004, teZ0], webCol, 0, mid);
    quad(s, [x0, -th0 * 0.68, sparZ0], [x1, -th1 * 0.68, sparZ1], [x1, -0.004, teZ1], [x0, -0.004, teZ0], band || CARAPACE_D, 0, mid);

    // Diagonal insectoid wing-vein cross-ribs
    if (i > 0 && i % 2 === 0) {
      tube(s, [x0, th0 * 0.35, leZ0], [x0 + side * 0.08, 0.008, teZ0 + 0.02], 0.018, 0.009, 5, BLADE_RIB);
    }
  }
  // Articulated armored wing-root joint cuff
  box(s, [side * 0.16, 0, 0.02], 0.34, 0.15, 0.30, TITANIUM);
  return soupGeometry(THREE, s);
}

// Translucent motion-blur wing-sweep arc for high-frequency dragonfly beat
function buildBlurArcGeometry(THREE, side, length) {
  const pos = [];
  const uv = [];
  const arcSteps = 10;
  const maxAng = 0.44;
  for (let i = 0; i < arcSteps; i++) {
    const t0 = i / arcSteps;
    const t1 = (i + 1) / arcSteps;
    const a0 = mix(-maxAng, maxAng, t0);
    const a1 = mix(-maxAng, maxAng, t1);
    const r0 = 0.55;
    const r1 = length * 0.96;
    const p00 = [side * Math.cos(a0) * r0, Math.sin(a0) * r0, 0.02];
    const p10 = [side * Math.cos(a0) * r1, Math.sin(a0) * r1, -0.18];
    const p11 = [side * Math.cos(a1) * r1, Math.sin(a1) * r1, -0.18];
    const p01 = [side * Math.cos(a1) * r0, Math.sin(a1) * r0, 0.02];
    pos.push(...p00, ...p10, ...p11, ...p00, ...p11, ...p01);
    uv.push(0, t0, 1, t0, 1, t1, 0, t0, 1, t1, 0, t1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

// Warm amber rear jet-boost thruster plumes
function buildFlames() {
  const pos = [], tArr = [], layerArr = [];
  const seg = 10;
  for (const s of [-1, 1]) {
    for (let layer = 0; layer < 2; layer++) {
      const r0 = layer === 0 ? 0.17 : 0.10;
      const len = layer === 0 ? 2.5 : 1.6;
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2;
        const a1 = ((i + 1) / seg) * Math.PI * 2;
        const x0 = s * NOZZLE_X + Math.cos(a0) * r0;
        const y0 = NOZZLE_Y + Math.sin(a0) * r0;
        const x1 = s * NOZZLE_X + Math.cos(a1) * r0;
        const y1 = NOZZLE_Y + Math.sin(a1) * r0;
        const tip = [s * NOZZLE_X, NOZZLE_Y, -len];
        pos.push(x0, y0, 0, x1, y1, 0, tip[0], tip[1], tip[2]);
        tArr.push(0, 0, 1);
        layerArr.push(layer, layer, layer);
      }
    }
  }
  return { pos, t: tArr, layer: layerArr };
}

function soupGeometry(THREE, s, pick) {
  const pos = [], nrm = [], col = [];
  for (let i = 0; i < s.kind.length; i++) {
    if (pick && !pick(s.kind[i])) continue;
    pos.push(s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2]);
    nrm.push(s.nrm[i * 3], s.nrm[i * 3 + 1], s.nrm[i * 3 + 2]);
    col.push(...lin([s.col[i * 3], s.col[i * 3 + 1], s.col[i * 3 + 2]]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

const PARTICLE_COUNT = 56;
function updateParticles(pData, time, jet, wash, groundY) {
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const seed = (i * 0.6180339887) % 1;
    const off = i * 5;
    if (i < 24 && jet > 0.02) {
      const life = (time * 3.8 + seed * 3) % 1;
      const side = i % 2 === 0 ? 1 : -1;
      const ang = seed * Math.PI * 2;
      const spread = 0.1 + life * 0.52;
      pData[off]     = side * NOZZLE_X + Math.cos(ang) * spread;
      pData[off + 1] = NOZZLE_Y + Math.sin(ang) * spread;
      pData[off + 2] = NOZZLE_Z - 0.8 - life * 5.0;
      pData[off + 3] = 0.30 + life * 0.85;
      pData[off + 4] = (1 - life) * 0.32 * jet;
    } else if (wash > 0.02) {
      const life = (time * 1.45 + seed * 4) % 1;
      const ang = seed * Math.PI * 2 + time * 0.35;
      const r = 1.6 + life * 7.4;
      pData[off]     = Math.cos(ang) * r;
      pData[off + 1] = groundY + 0.18 + Math.sin(life * Math.PI) * 1.05;
      pData[off + 2] = Math.sin(ang) * r;
      pData[off + 3] = 0.65 + life * 1.9;
      pData[off + 4] = Math.sin(life * Math.PI) * 0.34 * wash;
    } else {
      pData[off + 4] = 0;
    }
  }
}

/**
 * Newer-model 4-wing armored Dune Dragonfly Ornithopter.
 * Nose is +Z, up is +Y (same forward convention as Raptor Scout and Spice Jam players).
 * All 4 splayed insectoid footpads rest flush at y = -1.58 (GEAR_Y).
 *
 * options: { shadows = true, particles = true, mode = "glide", solo = false }
 * state:   { mode: "glide"|"jet"|"hover"|"landed", fold 0..1, flapSpeed, bank, pitch, jetPower, altitude }
 */
export function createDragonflyThopter(THREE, options = {}) {
  const shadows = options.shadows !== false;
  const solo = Boolean(options.solo);
  const group = new THREE.Group();
  group.name = solo ? "DragonflySolo" : "DragonflyThopter";
  const body = new THREE.Group();
  body.rotation.order = "YXZ";
  group.add(body);

  const disposables = [];
  const keep = (x) => (disposables.push(x), x);
  const shadowed = (m) => { m.castShadow = shadows; m.receiveShadow = shadows; return m; };

  // Armored dragonfly carapace hull + emissive console/optics + dark smoky compound-eye canopy glass
  const paint = options.patrol ? PATROL : SCOUT;
  const hull = buildHull(solo, paint);
  const hullMat = keep(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.44, metalness: 0.28, flatShading: true,
  }));
  const fuselage = shadowed(new THREE.Mesh(keep(soupGeometry(THREE, hull.solid, (k) => k !== 2)), hullMat));
  body.add(fuselage);
  body.add(new THREE.Mesh(
    keep(soupGeometry(THREE, hull.solid, (k) => k === 2)),
    keep(new THREE.MeshBasicMaterial({ vertexColors: true }))
  ));

  const glassMat = keep(new THREE.MeshStandardMaterial({
    color: options.patrol ? 0x480903 : solo ? 0x124666 : 0x3b2a18,
    emissive: options.patrol ? 0xbc1004 : solo ? 0x00739a : 0x331904,
    emissiveIntensity: 0.45,
    roughness: 0.08,
    metalness: 0.72,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
    side: THREE.DoubleSide,
    flatShading: true,
  }));
  const glass = new THREE.Mesh(keep(soupGeometry(THREE, hull.glass)), glassMat);
  glass.renderOrder = 2;
  body.add(glass);

  // 4 independently articulated sleek composite dragonfly blades (2 fore, 2 aft)
  const wingMat = keep(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.34, metalness: 0.34, flatShading: true,
  }));
  const blurMat = keep(new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color(0xc8c2b6) },
    },
    vertexShader: `varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uOpacity; uniform vec3 uColor; varying vec2 vUv;
      void main() {
        float radial = smoothstep(0.0, 0.20, vUv.x) * (1.0 - smoothstep(0.75, 1.0, vUv.x));
        float arc = sin(vUv.y * 3.14159265);
        float streak = 0.72 + 0.28 * sin(vUv.y * 28.0);
        float a = radial * arc * arc * streak * uOpacity;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor, a);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  }));

  // Short hindwings tuck behind the Solo. Both pairs fan out on the Midsize.
  const fore = solo
    ? { len: 5.95, chord: 1.04, baseSweep: 0.22, restSweep: 1.24, foldDihedral: 0.11 }
    : { len: 6.05, chord: 0.88, baseSweep: -0.12, restSweep: 0.94, foldDihedral: 0.14 };
  const aft = solo
    ? { len: 3.12, chord: 0.64, baseSweep: 0.59, restSweep: 1.38, foldDihedral: -0.09 }
    : { len: 5.50, chord: 0.81, baseSweep: 0.31, restSweep: 1.24, foldDihedral: 0.03 };
  const wingDefs = [
    { ...fore, name: "foreL", side: -1, pos: [-1.26, 0.34,  0.62], phaseOffset: 0 },
    { ...fore, name: "foreR", side:  1, pos: [ 1.26, 0.34,  0.62], phaseOffset: 0 },
    { ...aft, name: "aftL", side: -1, pos: [-1.18, 0.30, -0.48], phaseOffset: 1.92 },
    { ...aft, name: "aftR", side:  1, pos: [ 1.18, 0.30, -0.48], phaseOffset: 1.92 },
  ];

  const wings = wingDefs.map((def) => {
    const pivot = new THREE.Group();
    pivot.name = def.name;
    pivot.position.set(def.pos[0], def.pos[1], def.pos[2]);
    pivot.rotation.order = "YZX";
    const blade = shadowed(new THREE.Mesh(keep(buildWingGeometry(THREE, def.side, def.len, def.chord, solo, paint)), wingMat));
    pivot.add(blade);
    const blur = new THREE.Mesh(keep(buildBlurArcGeometry(THREE, def.side, def.len)), blurMat);
    blur.renderOrder = 3;
    blur.visible = false;
    pivot.add(blur);
    body.add(pivot);
    return { ...def, pivot, blur };
  });

  // 4 SPLAYED ARTICULATED INSECTOID LANDING LEGS (NO HELICOPTER SKIDS!)
  const legMat = keep(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.50, metalness: 0.32, flatShading: true,
  }));
  const legSpecs = [
    // Fore-left & fore-right legs: crouch forward & outward from chest thorax
    { name: "legFL", side: -1, fore: true,
      hip: [-0.88, -0.46,  1.62], knee: [-1.62, -0.26,  2.26], ankle: [-1.86, -1.46,  2.52], foot: [-1.90, GEAR_Y,  2.56] },
    { name: "legFR", side:  1, fore: true,
      hip: [ 0.88, -0.46,  1.62], knee: [ 1.62, -0.26,  2.26], ankle: [ 1.86, -1.46,  2.52], foot: [ 1.90, GEAR_Y,  2.56] },
    // Aft-left & aft-right legs: splay backward & outward from rear thorax
    { name: "legAL", side: -1, fore: false,
      hip: [-0.82, -0.42, -0.58], knee: [-1.68, -0.18, -1.24], ankle: [-1.96, -1.46, -1.62], foot: [-2.00, GEAR_Y, -1.66] },
    { name: "legAR", side:  1, fore: false,
      hip: [ 0.82, -0.42, -0.58], knee: [ 1.68, -0.18, -1.24], ankle: [ 1.96, -1.46, -1.62], foot: [ 2.00, GEAR_Y, -1.66] },
  ];
  const legs = legSpecs.map((spec) => {
    const pivot = new THREE.Group();
    pivot.name = spec.name;
    pivot.position.set(spec.hip[0], spec.hip[1], spec.hip[2]);
    pivot.rotation.order = "ZXY";
    const mesh = shadowed(new THREE.Mesh(
      keep(buildLegGeometry(THREE, spec.side, spec.hip, spec.knee, spec.ankle, spec.foot)),
      legMat
    ));
    pivot.add(mesh);
    body.add(pivot);
    return { ...spec, pivot };
  });

  // Twin rear jet-boost amber exhaust plumes
  const fl = buildFlames();
  const flameGeo = keep(new THREE.BufferGeometry());
  flameGeo.setAttribute("position", new THREE.Float32BufferAttribute(fl.pos, 3));
  flameGeo.setAttribute("aT", new THREE.Float32BufferAttribute(fl.t, 1));
  flameGeo.setAttribute("aLayer", new THREE.Float32BufferAttribute(fl.layer, 1));
  const flameMat = keep(new THREE.ShaderMaterial({
    uniforms: { uPower: { value: 0 }, uTime: { value: 0 },
      uExhaust: { value: new THREE.Color(options.exhaustColor ?? 0xffffff).convertLinearToSRGB() } },
    vertexShader: `attribute float aT; attribute float aLayer; uniform float uTime; varying float vT; varying float vL;
      void main() {
        vT = aT; vL = aLayer;
        vec3 p = position;
        p.x += sin(uTime * 54.0 + p.z * 6.0) * 0.03 * aT;
        p.y += cos(uTime * 46.0 + p.z * 5.0) * 0.03 * aT;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `uniform float uPower; uniform float uTime; uniform vec3 uExhaust; varying float vT; varying float vL;
      void main() {
        vec3 core = mix(vec3(1.0, 0.94, 0.72), vec3(1.0, 0.62, 0.16), smoothstep(0.0, 0.65, vT));
        vec3 outer = mix(vec3(1.0, 0.56, 0.12), vec3(0.85, 0.22, 0.04), smoothstep(0.05, 0.7, vT));
        vec3 c = mix(outer, core, vL);
        float a = pow(1.0 - vT, 1.35) * uPower * (0.86 + 0.14 * sin(vT * 30.0 - uTime * 62.0)) * mix(0.62, 0.95, vL);
        ${options.exhaustColor == null ? "" : "c = uExhaust * mix(.65,.92,vL);"}
        gl_FragColor = vec4(c * a * 1.4, a * 0.78);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    side: THREE.DoubleSide,
  }));
  const flames = new THREE.Mesh(flameGeo, flameMat);
  flames.position.z = NOZZLE_Z;
  flames.frustumCulled = false;
  body.add(flames);

  // Rotor-wash & jet exhaust dust particles
  const pData = new Float32Array(PARTICLE_COUNT * 5);
  const pBuffer = new THREE.InterleavedBuffer(pData, 5);
  pBuffer.setUsage(THREE.DynamicDrawUsage);
  const pGeo = keep(new THREE.BufferGeometry());
  pGeo.setAttribute("position", new THREE.InterleavedBufferAttribute(pBuffer, 3, 0));
  pGeo.setAttribute("aSize", new THREE.InterleavedBufferAttribute(pBuffer, 1, 3));
  pGeo.setAttribute("aAlpha", new THREE.InterleavedBufferAttribute(pBuffer, 1, 4));
  const pMat = keep(new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 500 }, uColor: { value: new THREE.Color(0xc99a62) } },
    vertexShader: `attribute float aSize; attribute float aAlpha; uniform float uScale; varying float vA;
      void main() {
        vA = aAlpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = min(96.0, aSize * uScale / max(1.0, -mv.z));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform vec3 uColor; varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = vA * smoothstep(1.0, 0.2, d);
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor, a);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
  }));
  const points = new THREE.Points(pGeo, pMat);
  points.frustumCulled = false;
  const sizeVec = new THREE.Vector2();
  points.onBeforeRender = (renderer, scene, camera) => {
    renderer.getDrawingBufferSize(sizeVec);
    pMat.uniforms.uScale.value = sizeVec.y * 0.5 * camera.projectionMatrix.elements[5];
  };
  if (options.particles !== false) group.add(points);

  // Rig state
  const rig = {
    mode: options.mode || "glide",
    time: 0,
    phase: 0,
    fold: 0,
    sweep: 0,
    amp: 0,
    freq: 0,
    dihedral: 0,
    jet: 0,
    gear: 1,
    bank: 0,
    pitch: 0,
    bob: 0,
    wash: 0,
  };

  function applyInstant(mode) {
    const p = PRESETS[mode] || PRESETS.glide;
    rig.mode = mode;
    rig.fold = p.fold;
    rig.sweep = p.sweep;
    rig.amp = p.amp;
    rig.freq = p.freq;
    rig.dihedral = p.dihedral;
    rig.jet = p.jet;
    rig.gear = p.gear;
    rig.pitch = p.pitch;
  }
  applyInstant(options.mode || "glide");

  function update(dt, state = {}) {
    dt = Math.min(Math.max(dt || 0, 0), 0.1);
    const mode = state.mode && PRESETS[state.mode] ? state.mode : rig.mode;
    rig.mode = mode;
    const p = PRESETS[mode];
    const rate = 1 - Math.exp(-5.5 * dt);

    const targetFold = state.fold !== undefined ? clamp01(state.fold) : p.fold;
    const targetSweep = state.fold !== undefined ? mix(0.04, 1.28, targetFold)
      : mode === "jet" ? (solo ? 1.03 : 0.82) : p.sweep;
    const targetJet = state.jetPower !== undefined ? clamp01(state.jetPower) : p.jet;
    const targetPitch = state.pitch !== undefined ? state.pitch : p.pitch;
    const targetBank = state.bank !== undefined ? state.bank : 0;
    const flapMult = state.flapSpeed !== undefined ? state.flapSpeed : 1;

    if (dt === 0) {
      rig.fold = targetFold;
      rig.sweep = targetSweep;
      rig.amp = p.amp;
      rig.freq = p.freq * flapMult;
      rig.dihedral = p.dihedral;
      rig.jet = targetJet;
      rig.gear = p.gear;
      rig.pitch = targetPitch;
      rig.bank = targetBank;
    } else {
      rig.fold = mix(rig.fold, targetFold, rate);
      rig.sweep = mix(rig.sweep, targetSweep, rate);
      rig.amp = mix(rig.amp, p.amp, rate);
      rig.freq = mix(rig.freq, p.freq * flapMult, rate);
      rig.dihedral = mix(rig.dihedral, p.dihedral, rate);
      rig.jet = mix(rig.jet, targetJet, 1 - Math.exp(-7 * dt));
      rig.gear = mix(rig.gear, p.gear, 1 - Math.exp(-4.5 * dt));
      rig.pitch = mix(rig.pitch, targetPitch, 1 - Math.exp(-6 * dt));
      rig.bank = mix(rig.bank, targetBank, 1 - Math.exp(-6 * dt));
    }

    rig.time += dt;
    rig.phase += dt * rig.freq * Math.PI * 2;

    const bobAmp = mode === "landed" ? 0 : p.bob;
    rig.bob = Math.sin(rig.phase * 0.5) * bobAmp * 0.45;
    body.position.y = rig.bob;
    body.rotation.set(-rig.pitch, 0, rig.bank);

    // 4-wing dragonfly articulation (out-of-phase fore/aft flutter; layered perched posture when landed)
    const blurStrength = clamp01((rig.amp - 0.08) * 2.2) * (1 - clamp01(rig.fold * 1.4));
    blurMat.uniforms.uOpacity.value = blurStrength * 0.34;

    for (const w of wings) {
      const s = w.side;
      const restedSweep = mix(rig.sweep + w.baseSweep * (1 - rig.fold), w.restSweep, rig.fold * (mode === "landed" ? 1 : 0));
      const wingPhase = rig.phase + w.phaseOffset;
      const flap = Math.sin(wingPhase) * rig.amp;
      const feather = Math.cos(wingPhase) * rig.amp * 0.28;
      const dihed = mix(rig.dihedral, w.foldDihedral, rig.fold);

      // Positive side (+X): +rotation.y sweeps backward (-Z toward abdomen)
      // Negative side (-X): -rotation.y sweeps backward (-Z toward abdomen)
      w.pivot.rotation.y = s * restedSweep;
      w.pivot.rotation.z = s * (dihed + flap);
      w.pivot.rotation.x = feather * (1 - rig.fold);

      w.blur.visible = blurStrength > 0.03;
      if (w.blur.visible) {
        w.blur.rotation.z = -s * flap * 0.85;
      }
    }

    // Fold / tuck the 4 insectoid legs flush against the ventral belly carapace when airborne
    const retract = 1 - rig.gear;
    for (const leg of legs) {
      // Tuck inward underneath the belly + fold fore legs backward and aft legs tighter along the belly
      leg.pivot.rotation.z = -leg.side * retract * 1.18;
      leg.pivot.rotation.y = leg.side * (leg.fore ? 0.55 : -0.35) * retract;
      leg.pivot.position.y = leg.hip[1] + retract * 0.26;
      leg.pivot.scale.setScalar(1 - retract * 0.28);
    }

    // Rear amber jet-boost exhaust plumes
    flames.visible = rig.jet > 0.01;
    if (flames.visible) {
      const pulse = 0.92 + 0.08 * Math.sin(rig.time * 47);
      flames.scale.set(
        0.78 + 0.22 * rig.jet,
        0.78 + 0.22 * rig.jet,
        Math.max(0.01, rig.jet * pulse)
      );
      flames.position.y = NOZZLE_Y * (1 - flames.scale.y);
      flameMat.uniforms.uPower.value = rig.jet;
      flameMat.uniforms.uTime.value = rig.time;
    }

    // Rotor-wash & exhaust dust particles
    const altitude = state.altitude === undefined ? p.alt : state.altitude;
    rig.wash += ((mode === "hover" && altitude < 14 ? 1 : 0) - rig.wash) * (1 - Math.exp(-2.8 * dt));
    if (options.particles !== false) {
      updateParticles(pData, rig.time, rig.jet, rig.wash, -altitude);
      pBuffer.needsUpdate = true;
      points.visible = rig.jet > 0.01 || rig.wash > 0.01;
    }
  }

  function getStats() {
    let triangles = 0, drawCalls = 0;
    group.traverse((o) => {
      if ((!o.isMesh && !o.isPoints) || !o.visible) return;
      drawCalls++;
      if (o.isMesh) {
        const g = o.geometry;
        triangles += ((g.index ? g.index.count : g.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1);
      }
    });
    return {
      mode: rig.mode,
      fold: rig.fold,
      wingspan: 2 * Math.max(...wings.map(w => Math.abs(w.pos[0]) + w.len * Math.cos(w.pivot.rotation.y))),
      jetPower: rig.jet,
      triangles,
      drawCalls,
    };
  }

  function dispose() {
    disposables.forEach((d) => d.dispose());
  }

  update(0, { mode: options.mode || "glide" });
  // Only rigid surfaces carry a player. Wings, legs and exhaust move independently.
  return { group, body, update, getStats, dispose, hullMeshes: [fuselage, glass] };
}
