// Spice Jam Dragonfly Thopter (newer-model 4-wing ornithopter).
// Zero-dependency ES module for Three.js: createDragonflyThopter(THREE, options).

const PRESETS = {
  glide:  { fold: 0,    sweep: 0.08, freq: 11.5, amp: 0.24, dihedral: 0.14, jet: 0, pitch: -0.02, bob: 0.12, alt: 15, gear: 0 },
  jet:    { fold: 0.72, sweep: 1.05, freq: 26.0, amp: 0.028, dihedral: -0.04, jet: 1, pitch: -0.06, bob: 0.03, alt: 11, gear: 0 },
  hover:  { fold: 0,    sweep: 0.0,  freq: 17.5, amp: 0.44, dihedral: 0.18, jet: 0, pitch: -0.08, bob: 0.20, alt: 6.5, gear: 0 },
  landed: { fold: 1,    sweep: 1.46, freq: 0.0,  amp: 0.0,  dihedral: 0.06, jet: 0, pitch: 0.0,   bob: 0.0,  alt: 1.58, gear: 1 },
};

const GEAR_Y = -1.58;
const NOZZLE_Z = -1.62;
const NOZZLE_X = 0.56;
const NOZZLE_Y = 0.08;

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

// Weathered matte desert-military palette (charcoal-titanium, olive-slate, sand-dusted accents)
const CHARCOAL   = [0.22, 0.24, 0.25];
const CHARCOAL_D = [0.13, 0.14, 0.15];
const OLIVE      = [0.33, 0.35, 0.28];
const OLIVE_D    = [0.23, 0.25, 0.20];
const TITANIUM   = [0.46, 0.48, 0.49];
const SAND_DUST  = [0.56, 0.48, 0.36];
const GUNMETAL   = [0.16, 0.17, 0.18];
const AMBER_GLOW = [1.0,  0.66, 0.22];
const BLADE_SPAR = [0.26, 0.28, 0.30];
const BLADE_RIB  = [0.44, 0.46, 0.47];
const BLADE_WEB  = [0.17, 0.19, 0.20];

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

// Loft octagonal cross-sections along Z for an angular faceted stealth-insectoid fuselage.
function loftSections(s, sections, kind = 0) {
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
  // Cap front & back
  const cap = (sec) => {
    const c = [0, sec.cy, sec.z];
    const inside = [0, sec.cy, sec.z + (sec === sections[0] ? -0.5 : 0.5)];
    for (let j = 0; j < sec.pts.length; j++) {
      const j1 = (j + 1) % sec.pts.length;
      tri(s, c, [sec.pts[j][0], sec.pts[j][1], sec.z], [sec.pts[j1][0], sec.pts[j1][1], sec.z], sec.col, kind, inside);
    }
  };
  cap(sections[0]);
  cap(sections[sections.length - 1]);
}

function makeOctagon(wTop, wMid, wBot, yTop, yMidUp, yMidDn, yBot) {
  return [
    [-wTop, yTop],
    [ wTop, yTop],
    [ wMid, yMidUp],
    [ wMid * 0.92, yMidDn],
    [ wBot, yBot],
    [-wBot, yBot],
    [-wMid * 0.92, yMidDn],
    [-wMid, yMidUp],
  ];
}

function buildHull() {
  const solid = soup();
  const glass = soup();

  // 1. Main lower/mid armored fuselage (nose +4.65 to aft bulkhead -1.55)
  const hullSections = [
    // Sharp armored nose tip
    { z: 4.65, cy: -0.26, col: CHARCOAL, pts: makeOctagon(0.08, 0.14, 0.08, -0.14, -0.20, -0.32, -0.38) },
    // Nose sensor/chin bevel
    { z: 3.95, cy: -0.20, col: OLIVE, faceCols: [OLIVE, OLIVE, CHARCOAL, SAND_DUST, SAND_DUST, SAND_DUST, CHARCOAL, OLIVE],
      pts: makeOctagon(0.28, 0.52, 0.34, 0.06, -0.06, -0.44, -0.58) },
    // Forward cockpit tub (glass sits above yMidUp)
    { z: 2.85, cy: -0.18, col: OLIVE, faceCols: [CHARCOAL_D, CHARCOAL, OLIVE, SAND_DUST, SAND_DUST, SAND_DUST, OLIVE, CHARCOAL],
      pts: makeOctagon(0.50, 0.80, 0.52, 0.16, 0.04, -0.56, -0.78) },
    // Mid-cockpit widest armored waist
    { z: 1.45, cy: -0.12, col: OLIVE, faceCols: [CHARCOAL_D, CHARCOAL, OLIVE, SAND_DUST, SAND_DUST, SAND_DUST, OLIVE, CHARCOAL],
      pts: makeOctagon(0.62, 0.92, 0.58, 0.24, 0.12, -0.58, -0.82) },
    // Dorsal engine transition behind canopy
    { z: 0.45, cy: 0.02, col: OLIVE, faceCols: [OLIVE, CHARCOAL, OLIVE_D, SAND_DUST, SAND_DUST, SAND_DUST, OLIVE_D, CHARCOAL],
      pts: makeOctagon(0.62, 0.94, 0.54, 0.84, 0.56, -0.52, -0.78) },
    // Main wing-actuator engine core
    { z: -0.65, cy: 0.04, col: OLIVE_D, faceCols: [OLIVE, CHARCOAL, OLIVE_D, SAND_DUST, SAND_DUST, SAND_DUST, OLIVE_D, CHARCOAL],
      pts: makeOctagon(0.56, 0.88, 0.46, 0.88, 0.54, -0.44, -0.68) },
    // Aft engine taper / jet nozzle bulkhead
    { z: -1.55, cy: 0.10, col: CHARCOAL, faceCols: [CHARCOAL, CHARCOAL_D, CHARCOAL_D, SAND_DUST, SAND_DUST, SAND_DUST, CHARCOAL_D, CHARCOAL_D],
      pts: makeOctagon(0.36, 0.62, 0.30, 0.68, 0.36, -0.26, -0.44) },
  ];
  loftSections(solid, hullSections);

  // 2. Slender segmented dragonfly tail boom (-1.45 to -5.15)
  const tailSections = [
    { z: -1.45, cy: 0.24, col: OLIVE_D, pts: makeOctagon(0.28, 0.42, 0.22, 0.60, 0.42, 0.02, -0.14) },
    { z: -2.45, cy: 0.28, col: OLIVE,   pts: makeOctagon(0.21, 0.32, 0.16, 0.56, 0.40, 0.12, -0.02) },
    { z: -3.55, cy: 0.32, col: OLIVE_D, pts: makeOctagon(0.15, 0.24, 0.12, 0.52, 0.40, 0.20, 0.08) },
    { z: -4.55, cy: 0.34, col: CHARCOAL, pts: makeOctagon(0.11, 0.17, 0.09, 0.47, 0.38, 0.24, 0.16) },
    { z: -5.20, cy: 0.35, col: CHARCOAL_D, pts: makeOctagon(0.05, 0.08, 0.05, 0.41, 0.36, 0.28, 0.24) },
  ];
  loftSections(solid, tailSections);

  // Segmented exo-skeleton ribs along the dragonfly tail boom
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    const z = mix(-1.75, -4.45, t);
    const w = mix(0.84, 0.38, t);
    const h = mix(0.68, 0.34, t);
    const y = mix(0.26, 0.34, t);
    box(solid, [0, y + h * 0.12, z], w, h * 0.85, 0.11, i % 2 === 0 ? CHARCOAL : TITANIUM);
  }

  // Twin angled V-tail / dragonfly stabilizer fins at tail tip
  for (const s of [-1, 1]) {
    // Upper swept V-tail fin
    fin(solid,
      [s * 0.08, 0.38, -4.10],
      [s * 0.06, 0.36, -5.08],
      [s * 1.48, 1.18, -4.75],
      [s * 1.38, 1.12, -5.42],
      0.065, OLIVE);
    // Leading-edge titanium trim on V-tail
    tube(solid, [s * 0.08, 0.38, -4.10], [s * 1.48, 1.18, -4.75], 0.036, 0.022, 6, TITANIUM);
    // Lower sleek counter-finlet
    fin(solid,
      [s * 0.06, 0.24, -4.25],
      [s * 0.05, 0.24, -5.02],
      [s * 0.56, -0.14, -4.78],
      [s * 0.48, -0.14, -5.24],
      0.045, CHARCOAL);
  }

  // 3. Multi-pane faceted glass greenhouse canopy + dark titanium struts
  // Canopy silhouette rises from nose (z=3.95, y=0.06) to peak (z=1.55, y=0.96) and joins dorsal spine (z=0.45, y=0.84)
  const C = {
    nL: [-0.28, 0.06, 3.95], nR: [0.28, 0.06, 3.95],
    fL: [-0.54, 0.14, 2.85], fR: [0.54, 0.14, 2.85],
    fTL: [-0.36, 0.72, 2.55], fTR: [0.36, 0.72, 2.55],
    mL: [-0.74, 0.20, 1.45], mR: [0.74, 0.20, 1.45],
    mTL: [-0.46, 0.96, 1.40], mTR: [0.46, 0.96, 1.40],
    bL: [-0.66, 0.46, 0.45], bR: [0.66, 0.46, 0.45],
    bTL: [-0.50, 0.86, 0.45], bTR: [0.50, 0.86, 0.45],
  };
  const canopyInside = [0, 0.35, 1.9];
  // Front windshield pane
  quad(glass, C.nL, C.nR, C.fTR, C.fTL, AMBER_GLOW, 0, canopyInside);
  // Roof panes
  quad(glass, C.fTL, C.fTR, C.mTR, C.mTL, AMBER_GLOW, 0, canopyInside);
  quad(glass, C.mTL, C.mTR, C.bTR, C.bTL, AMBER_GLOW, 0, canopyInside);
  // Side faceted panes (left & right)
  tri(glass, C.nR, C.fR, C.fTR, AMBER_GLOW, 0, canopyInside);
  tri(glass, C.nL, C.fTL, C.fL, AMBER_GLOW, 0, canopyInside);
  quad(glass, C.fR, C.mR, C.mTR, C.fTR, AMBER_GLOW, 0, canopyInside);
  quad(glass, C.fL, C.fTL, C.mTL, C.mL, AMBER_GLOW, 0, canopyInside);
  quad(glass, C.mR, C.bR, C.bTR, C.mTR, AMBER_GLOW, 0, canopyInside);
  quad(glass, C.mL, C.mTL, C.bTL, C.bL, AMBER_GLOW, 0, canopyInside);

  // Dark titanium canopy frame struts
  const struts = [
    [C.nL, C.fTL], [C.nR, C.fTR],
    [C.fTL, C.mTL], [C.fTR, C.mTR],
    [C.mTL, C.bTL], [C.mTR, C.bTR],
    [C.fTL, C.fTR], [C.mTL, C.mTR], [C.bTL, C.bTR],
    [C.fL, C.fTL], [C.fR, C.fTR],
    [C.mL, C.mTL], [C.mR, C.mTR],
    [C.bL, C.bTL], [C.bR, C.bTR],
    [C.nL, C.fL], [C.nR, C.fR],
    [C.fL, C.mL], [C.fR, C.mR],
    [C.mL, C.bL], [C.mR, C.bR],
  ];
  for (const [a, b] of struts) tube(solid, a, b, 0.036, 0.036, 6, CHARCOAL_D);

  // Cockpit interior: dark bulkhead, dual pilot seats, glowing amber instrument console
  box(solid, [0, 0.34, 0.62], 1.10, 0.72, 0.14, CHARCOAL_D);
  for (const s of [-0.28, 0.28]) {
    box(solid, [s, 0.34, 1.32], 0.36, 0.62, 0.14, GUNMETAL); // seat back
    box(solid, [s, 0.66, 1.28], 0.24, 0.18, 0.12, CHARCOAL); // headrest
    box(solid, [s, 0.10, 1.60], 0.36, 0.12, 0.44, GUNMETAL); // cushion
  }
  box(solid, [0, 0.20, 2.55], 0.88, 0.24, 0.50, CHARCOAL_D); // dash shroud
  // Glowing amber holographic cockpit console & wingtip nav pips (kind = 2 -> MeshBasicMaterial)
  box(solid, [0, 0.33, 2.56], 0.72, 0.06, 0.16, AMBER_GLOW, 2);
  box(solid, [0, 0.26, 2.34], 0.46, 0.08, 0.04, [1.0, 0.55, 0.14], 2);

  // 4. Dorsal engine hump, sand-filter shoulder intakes, & 4 rotary wing-actuator drums
  box(solid, [0, 0.96, -0.15], 0.86, 0.24, 1.65, CHARCOAL);
  box(solid, [0, 1.06, -0.25], 0.44, 0.12, 1.25, TITANIUM);
  // Forward chin / ventral air intake scoop
  box(solid, [0, -0.78, 2.25], 0.74, 0.26, 1.35, CHARCOAL_D);
  box(solid, [0, -0.78, 2.94], 0.60, 0.18, 0.08, GUNMETAL);
  // Side armored sponson cheeks & dorsal sand filters
  for (const s of [-1, 1]) {
    box(solid, [s * 0.82, 0.18, 0.60], 0.24, 0.42, 1.30, OLIVE_D);
    box(solid, [s * 0.76, 0.58, -0.15], 0.32, 0.34, 1.55, CHARCOAL);
    // Fore & aft rotary gimbal drums (where the 4 dragonfly blades attach)
    tube(solid, [s * 0.58, 0.56, 0.36], [s * 0.96, 0.56, 0.36], 0.18, 0.15, 10, TITANIUM);
    tube(solid, [s * 0.54, 0.50, -0.72], [s * 0.90, 0.50, -0.72], 0.17, 0.14, 10, TITANIUM);
    // Rear twin jet-boost nozzles under the aft shoulders
    tube(solid, [s * NOZZLE_X, NOZZLE_Y, -0.85], [s * NOZZLE_X, NOZZLE_Y, NOZZLE_Z], 0.28, 0.22, 12, CHARCOAL_D);
    tube(solid, [s * NOZZLE_X, NOZZLE_Y, -1.52], [s * NOZZLE_X, NOZZLE_Y, NOZZLE_Z - 0.04], 0.18, 0.17, 10, [0.42, 0.22, 0.10]);
  }

  // Nose optics / rangefinder pod under the beak
  box(solid, [0, -0.58, 3.85], 0.32, 0.20, 0.44, CHARCOAL_D);
  tube(solid, [0, -0.58, 4.02], [0, -0.58, 4.16], 0.075, 0.075, 8, TITANIUM);

  return { solid, glass };
}

// Build one sleek narrow composite dragonfly wing blade extending along +X (side = +1) or -X (side = -1).
function buildWingGeometry(THREE, side, length, chord) {
  const s = soup();
  const segs = 10;
  // Airfoil-like faceted composite blade: thick dark leading-edge spar + tapered thin trailing membrane
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const x0 = side * (0.14 + t0 * length);
    const x1 = side * (0.14 + t1 * length);
    // Tapered dragonfly planform: swells slightly at 25% span, then tapers to a sharp knife tip
    const planform = (t) => Math.sin(Math.pow(t, 0.55) * Math.PI * 0.92) * 0.72 + (1 - t) * 0.42;
    const c0 = chord * Math.max(0.10, planform(t0));
    const c1 = chord * Math.max(0.06, planform(t1));
    // Slight forward sweep on leading edge near root, swept tip
    const leZ0 = 0.18 - t0 * 0.14 - t0 * t0 * 0.18;
    const leZ1 = 0.18 - t1 * 0.14 - t1 * t1 * 0.18;
    const teZ0 = leZ0 - c0;
    const teZ1 = leZ1 - c1;
    const sparZ0 = leZ0 - c0 * 0.28;
    const sparZ1 = leZ1 - c1 * 0.28;
    const th0 = mix(0.065, 0.014, t0);
    const th1 = mix(0.065, 0.012, t1);
    const mid = [(x0 + x1) * 0.5, 0, (leZ0 + teZ0 + leZ1 + teZ1) * 0.25];

    // Leading-edge brushed titanium/carbon spar (top & bottom)
    quad(s, [x0, th0, leZ0], [x1, th1, leZ1], [x1, th1 * 0.7, sparZ1], [x0, th0 * 0.7, sparZ0], BLADE_SPAR, 0, mid);
    quad(s, [x0, -th0, leZ0], [x1, -th1, leZ1], [x1, -th1 * 0.7, sparZ1], [x0, -th0 * 0.7, sparZ0], CHARCOAL_D, 0, mid);
    // Leading edge nose cap
    quad(s, [x0, th0, leZ0], [x1, th1, leZ1], [x1, -th1, leZ1], [x0, -th0, leZ0], TITANIUM, 0, mid);

    // Trailing composite membrane (top & bottom)
    const webCol = i % 2 === 0 ? BLADE_WEB : CHARCOAL;
    quad(s, [x0, th0 * 0.7, sparZ0], [x1, th1 * 0.7, sparZ1], [x1, 0.004, teZ1], [x0, 0.004, teZ0], webCol, 0, mid);
    quad(s, [x0, -th0 * 0.7, sparZ0], [x1, -th1 * 0.7, sparZ1], [x1, -0.004, teZ1], [x0, -0.004, teZ0], CHARCOAL_D, 0, mid);

    // Structural cross-rib every 2 segments
    if (i > 0 && i % 2 === 0) {
      tube(s, [x0, th0 * 0.4, leZ0], [x0, 0.01, teZ0 + 0.02], 0.020, 0.010, 5, BLADE_RIB);
    }
  }
  // Root actuator cuff
  box(s, [side * 0.16, 0, 0.02], 0.34, 0.16, 0.34, TITANIUM);
  return soupGeometry(THREE, s);
}

// Build one landing skid assembly (left or right). Bottom of skid shoe sits at local y = GEAR_Y (-1.58).
function buildSkidGeometry(THREE, side) {
  const s = soup();
  const sx = side * 1.18;
  const attachX = side * 0.56;
  const attachY = -0.68;
  const shoeY = GEAR_Y + 0.06;

  // Front & rear angled hydraulic struts
  tube(s, [attachX, attachY, 1.55], [sx, shoeY + 0.04, 1.65], 0.065, 0.055, 8, TITANIUM);
  tube(s, [attachX, attachY, -0.55], [sx, shoeY + 0.04, -0.65], 0.065, 0.055, 8, TITANIUM);
  // Diagonal cross-brace
  tube(s, [attachX, attachY, 0.50], [sx, shoeY + 0.04, 1.65], 0.036, 0.036, 6, CHARCOAL);
  tube(s, [attachX, attachY, 0.50], [sx, shoeY + 0.04, -0.65], 0.036, 0.036, 6, CHARCOAL);

  // Wide sand-shoe skid bar (bottom at y = GEAR_Y)
  box(s, [sx, shoeY, 0.55], 0.24, 0.12, 3.65, CHARCOAL_D);
  // Upturned front ski tip
  fin(s,
    [sx - 0.11, shoeY + 0.06, 2.36],
    [sx + 0.11, shoeY + 0.06, 2.36],
    [sx - 0.09, shoeY + 0.28, 2.74],
    [sx + 0.09, shoeY + 0.28, 2.74],
    0.09, SAND_DUST);
  // Rear bumper cap
  box(s, [sx, shoeY + 0.03, -1.32], 0.22, 0.12, 0.22, TITANIUM);

  return soupGeometry(THREE, s);
}

// Semi-transparent motion-blur wing-sweep arc mesh for high-frequency dragonfly wing beat.
function buildBlurArcGeometry(THREE, side, length) {
  const pos = [];
  const uv = [];
  const arcSteps = 10;
  const maxAng = 0.42;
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

// Warm amber rear jet-boost exhaust plumes for both nozzles.
function buildFlames() {
  const pos = [], tArr = [], layerArr = [];
  const seg = 10;
  for (const s of [-1, 1]) {
    for (let layer = 0; layer < 2; layer++) {
      const r0 = layer === 0 ? 0.19 : 0.11;
      const len = layer === 0 ? 2.6 : 1.7;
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
      const spread = 0.1 + life * 0.55;
      pData[off]     = side * NOZZLE_X + Math.cos(ang) * spread;
      pData[off + 1] = NOZZLE_Y + Math.sin(ang) * spread;
      pData[off + 2] = NOZZLE_Z - 0.8 - life * 5.2;
      pData[off + 3] = 0.32 + life * 0.9;
      pData[off + 4] = (1 - life) * 0.32 * jet;
    } else if (wash > 0.02) {
      const life = (time * 1.45 + seed * 4) % 1;
      const ang = seed * Math.PI * 2 + time * 0.35;
      const r = 1.4 + life * 7.2;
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
 * Newer-model 4-wing Dragonfly Ornithopter.
 * Nose is +Z, up is +Y (same forward convention as Raptor Scout and Spice Jam players).
 * Lowest deployed skid point sits at y = -1.58 (GEAR_Y).
 *
 * options: { shadows = true, particles = true, mode = "glide" }
 * state:   { mode: "glide"|"jet"|"hover"|"landed", fold 0..1, flapSpeed, bank, pitch, jetPower, altitude }
 */
export function createDragonflyThopter(THREE, options = {}) {
  const shadows = options.shadows !== false;
  const group = new THREE.Group();
  group.name = "DragonflyThopter";
  const body = new THREE.Group();
  body.rotation.order = "YXZ";
  group.add(body);

  const disposables = [];
  const keep = (x) => (disposables.push(x), x);
  const shadowed = (m) => { m.castShadow = shadows; m.receiveShadow = shadows; return m; };

  // Hull + glowing cockpit console + faceted amber-tinted canopy glass
  const hull = buildHull();
  const hullMat = keep(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.48, metalness: 0.24, flatShading: true,
  }));
  body.add(shadowed(new THREE.Mesh(keep(soupGeometry(THREE, hull.solid, (k) => k !== 2)), hullMat)));
  body.add(new THREE.Mesh(
    keep(soupGeometry(THREE, hull.solid, (k) => k === 2)),
    keep(new THREE.MeshBasicMaterial({ vertexColors: true }))
  ));

  const glassMat = keep(new THREE.MeshStandardMaterial({
    color: 0xd49038,
    emissive: 0x452204,
    emissiveIntensity: 0.42,
    roughness: 0.09,
    metalness: 0.55,
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
    side: THREE.DoubleSide,
    flatShading: true,
  }));
  const glass = new THREE.Mesh(keep(soupGeometry(THREE, hull.glass)), glassMat);
  glass.renderOrder = 2;
  body.add(glass);

  // 4 independently articulated narrow composite dragonfly blades (2 fore, 2 aft)
  const wingMat = keep(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.36, metalness: 0.32, flatShading: true,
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
        float radial = smoothstep(0.0, 0.22, vUv.x) * (1.0 - smoothstep(0.75, 1.0, vUv.x));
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

  const wingDefs = [
    { name: "foreL", side: -1, pos: [-0.90, 0.56,  0.36], len: 5.85, chord: 0.64, phaseOffset: 0.0,  baseSweep: -0.06, foldDihedral: 0.08 },
    { name: "foreR", side:  1, pos: [ 0.90, 0.56,  0.36], len: 5.85, chord: 0.64, phaseOffset: 0.0,  baseSweep: -0.06, foldDihedral: 0.08 },
    { name: "aftL",  side: -1, pos: [-0.84, 0.50, -0.72], len: 5.35, chord: 0.58, phaseOffset: 1.92, baseSweep:  0.14, foldDihedral: 0.01 },
    { name: "aftR",  side:  1, pos: [ 0.84, 0.50, -0.72], len: 5.35, chord: 0.58, phaseOffset: 1.92, baseSweep:  0.14, foldDihedral: 0.01 },
  ];

  const wings = wingDefs.map((def) => {
    const pivot = new THREE.Group();
    pivot.name = def.name;
    pivot.position.set(def.pos[0], def.pos[1], def.pos[2]);
    pivot.rotation.order = "YZX";
    const blade = shadowed(new THREE.Mesh(keep(buildWingGeometry(THREE, def.side, def.len, def.chord)), wingMat));
    pivot.add(blade);
    const blur = new THREE.Mesh(keep(buildBlurArcGeometry(THREE, def.side, def.len)), blurMat);
    blur.renderOrder = 3;
    blur.visible = false;
    pivot.add(blur);
    body.add(pivot);
    return { ...def, pivot, blur };
  });

  // Articulated retracting twin landing skids
  const skidMat = keep(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.55, metalness: 0.28, flatShading: true,
  }));
  const skids = [-1, 1].map((side) => {
    const g = new THREE.Group();
    g.name = side < 0 ? "skidL" : "skidR";
    const mesh = shadowed(new THREE.Mesh(keep(buildSkidGeometry(THREE, side)), skidMat));
    g.add(mesh);
    body.add(g);
    return { side, group: g };
  });

  // Twin rear jet-boost amber exhaust plumes
  const fl = buildFlames();
  const flameGeo = keep(new THREE.BufferGeometry());
  flameGeo.setAttribute("position", new THREE.Float32BufferAttribute(fl.pos, 3));
  flameGeo.setAttribute("aT", new THREE.Float32BufferAttribute(fl.t, 1));
  flameGeo.setAttribute("aLayer", new THREE.Float32BufferAttribute(fl.layer, 1));
  const flameMat = keep(new THREE.ShaderMaterial({
    uniforms: { uPower: { value: 0 }, uTime: { value: 0 } },
    vertexShader: `attribute float aT; attribute float aLayer; uniform float uTime; varying float vT; varying float vL;
      void main() {
        vT = aT; vL = aLayer;
        vec3 p = position;
        p.x += sin(uTime * 54.0 + p.z * 6.0) * 0.03 * aT;
        p.y += cos(uTime * 46.0 + p.z * 5.0) * 0.03 * aT;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `uniform float uPower; uniform float uTime; varying float vT; varying float vL;
      void main() {
        vec3 core = mix(vec3(1.0, 0.94, 0.72), vec3(1.0, 0.62, 0.16), smoothstep(0.0, 0.65, vT));
        vec3 outer = mix(vec3(1.0, 0.56, 0.12), vec3(0.85, 0.22, 0.04), smoothstep(0.05, 0.7, vT));
        vec3 c = mix(outer, core, vL);
        float a = pow(1.0 - vT, 1.35) * uPower * (0.86 + 0.14 * sin(vT * 30.0 - uTime * 62.0)) * mix(0.62, 0.95, vL);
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
    const targetSweep = state.fold !== undefined ? mix(0.04, 1.46, targetFold) : p.sweep;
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

    // Subtle fuselage flutter bob when hovering/cruising
    const bobAmp = mode === "landed" ? 0 : p.bob;
    rig.bob = Math.sin(rig.phase * 0.5) * bobAmp * 0.45;
    body.position.y = rig.bob;
    body.rotation.set(-rig.pitch, 0, rig.bank);

    // Update all 4 wings independently (out-of-phase fore/aft dragonfly beat)
    const blurStrength = clamp01((rig.amp - 0.08) * 2.2) * (1 - clamp01(rig.fold * 1.4));
    blurMat.uniforms.uOpacity.value = blurStrength * 0.34;

    for (const w of wings) {
      const s = w.side;
      const sweep = rig.sweep + w.baseSweep * (1 - rig.fold);
      const wingPhase = rig.phase + w.phaseOffset;
      const flap = Math.sin(wingPhase) * rig.amp;
      const feather = Math.cos(wingPhase) * rig.amp * 0.28;
      const dihed = mix(rig.dihedral, w.foldDihedral, rig.fold);

      // Positive side (+X): +rotation.y sweeps backward (-Z toward tail)
      // Negative side (-X): -rotation.y sweeps backward (-Z toward tail)
      w.pivot.rotation.y = s * sweep;
      // Right wing (+1): positive rotation.z lifts up (+Y); Left wing (-1): negative lifts up (+Y)
      w.pivot.rotation.z = s * (dihed + flap);
      // Aerodynamic pitch twist during stroke
      w.pivot.rotation.x = feather * (1 - rig.fold);

      w.blur.visible = blurStrength > 0.03;
      if (w.blur.visible) {
        w.blur.rotation.z = -s * flap * 0.85;
      }
    }

    // Retract / deploy landing skids smoothly
    const retract = 1 - rig.gear;
    for (const sk of skids) {
      sk.group.position.y = retract * 0.62;
      sk.group.position.x = -sk.side * retract * 0.34;
      sk.group.rotation.z = -sk.side * retract * 0.26;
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

    // Dust wash & exhaust particles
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
      wingspan: (0.90 + 5.85) * 2 * Math.cos(rig.sweep),
      jetPower: rig.jet,
      triangles,
      drawCalls,
    };
  }

  function dispose() {
    disposables.forEach((d) => d.dispose());
  }

  update(0, { mode: options.mode || "glide" });
  return { group, update, getStats, dispose };
}
