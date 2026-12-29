// Spice Jam Raptor Scout ornithopter. Zero-dependency ES module for Three.js r160: createRaptorScout(THREE, options).

const PRESETS = {
  glide: { fold: 0, freq: 0.45, amp: 0.24, dihedral: 0.24, jet: 0, pitch: 0, bob: 0.18, alt: 15, speed: 18 },
  jet: { fold: 1, freq: 0.9, amp: 0.2, dihedral: -0.02, jet: 1, pitch: -0.02, bob: 0.04, alt: 11, speed: 55 },
  hover: { fold: 0, freq: 1.1, amp: 0.6, dihedral: 0.22, jet: 0, pitch: -0.1, bob: 0.48, alt: 6.5, speed: 0 },
  landed: { fold: 1, freq: 0.2, amp: 0, dihedral: 0.12, jet: 0, pitch: 0, bob: 0, alt: 1.5, speed: 0 }
};
const GEAR_Y = -1.5;
const NOZZLE_Z = -4.05;
const POD_X = 1.9;
const POD_Y = -0.2;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => mul(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));
const mix = (a, b, t) => a + (b - a) * t;
const lerp3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const soup = () => ({ pos: [], nrm: [], col: [], kind: [], uv: [] });
function tri(s, a, b, c, col, kind, inside) {
  let n = cross(sub(b, a), sub(c, a));
  if (Math.hypot(n[0], n[1], n[2]) < 1e-9) return;
  if (inside && dot(n, sub(a, inside)) < 0) {
    const t = b;
    b = c;
    c = t;
    n = mul(n, -1);
  }
  n = norm(n);
  for (const p of [a, b, c]) {
    s.pos.push(p[0], p[1], p[2]);
    s.nrm.push(n[0], n[1], n[2]);
    s.col.push(col[0], col[1], col[2]);
    s.kind.push(kind);
    s.uv.push(0, 0);
  }
}
const quad = (s, a, b, c, d, col, kind, inside) => {
  tri(s, a, b, c, col, kind, inside);
  tri(s, a, c, d, col, kind, inside);
};
function tube(s, a, b, r0, r1, seg, col, kind, caps = true) {
  const d = norm(sub(b, a));
  const u = norm(cross(Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], d));
  const v = cross(d, u);
  const mid = lerp3(a, b, 0.5);
  const ring = (c, r, i) => {
    const t = i / seg * Math.PI * 2;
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
function fin(s, a, b, c, d, th, col, kind) {
  const n = mul(norm(cross(sub(b, a), sub(c, a))), th / 2);
  const mid = mul(add(add(a, b), add(c, d)), 0.25);
  const p = [a, b, d, c].map((v) => add(v, n)), q = [a, b, d, c].map((v) => sub(v, n));
  quad(s, p[0], p[1], p[2], p[3], col, kind, mid);
  quad(s, q[0], q[1], q[2], q[3], col, kind, mid);
  for (let i = 0; i < 4; i++) quad(s, p[i], p[(i + 1) % 4], q[(i + 1) % 4], q[i], col, kind, mid);
}
function box(s, c, w, h, l, col, kind) {
  const p = (x, y, z) => [c[0] + x * w / 2, c[1] + y * h / 2, c[2] + z * l / 2];
  quad(s, p(-1, 1, -1), p(1, 1, -1), p(1, 1, 1), p(-1, 1, 1), col, kind, c);
  quad(s, p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1), col, kind, c);
  quad(s, p(1, -1, -1), p(1, 1, -1), p(1, 1, 1), p(1, -1, 1), col, kind, c);
  quad(s, p(-1, -1, -1), p(-1, 1, -1), p(-1, 1, 1), p(-1, -1, 1), col, kind, c);
  quad(s, p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1), col, kind, c);
  quad(s, p(-1, -1, -1), p(1, -1, -1), p(1, 1, -1), p(-1, 1, -1), col, kind, c);
}
const OLIVE = [0.31, 0.32, 0.22];
const OLIVE_D = [0.22, 0.24, 0.18];
const OLIVE_L = [0.39, 0.39, 0.27];
const GUN = [0.3, 0.31, 0.31];
const DARK = [0.09, 0.09, 0.085];
const BRONZE = [0.47, 0.37, 0.25];
const STEEL = [0.58, 0.58, 0.55];
const STEEL_D = [0.43, 0.44, 0.43];
const WARM = [1, 0.62, 0.22];
function buildHull() {
  const s = soup(), glass = soup();
  const st = [[4.75, 0.3, -0.12, -0.45], [4.3, 0.72, 0.08, -0.72], [3.2, 1.05, 0.25, -0.9], [1.6, 1.22, 0.4, -0.95], [0.2, 1.18, 0.88, -0.9], [-1.3, 0.92, 0.76, -0.68], [-2.8, 0.52, 0.5, -0.28], [-4.1, 0.22, 0.34, 0.02], [-4.75, 0.07, 0.29, 0.16]];
  const ring = (r) => {
    const [z, w, t, b] = r;
    const m = (t + b) / 2, h = (t - b) / 2;
    return [[0.42 * w, t, z], [0.82 * w, m + h * 0.62, z], [w, m - h * 0.08, z], [0.72 * w, m - h * 0.75, z], [0.34 * w, b, z], [-0.34 * w, b, z], [-0.72 * w, m - h * 0.75, z], [-w, m - h * 0.08, z], [-0.82 * w, m + h * 0.62, z], [-0.42 * w, t, z]];
  };
  const facetCol = [OLIVE_L, OLIVE, OLIVE, GUN, DARK, GUN, OLIVE, OLIVE, OLIVE_L, OLIVE];
  for (let i = 0; i < st.length - 1; i++) {
    const a = ring(st[i]), b = ring(st[i + 1]);
    const inside = [0, (st[i][2] + st[i][3] + st[i + 1][2] + st[i + 1][3]) / 4, (st[i][0] + st[i + 1][0]) / 2];
    for (let j = 0; j < 10; j++) {
      const k = (j + 1) % 10;
      let c = facetCol[j];
      if ((i * 5 + (j < 5 ? j : 9 - j) * 3) % 7 === 0) c = OLIVE_D;
      if (i === 4 && (j === 1 || j === 7)) c = GUN;
      quad(s, a[j], a[k], b[k], b[j], c, c === GUN ? 1 : c === DARK ? 3 : 0, inside);
    }
  }
  const capA = ring(st[0]), capB = ring(st[st.length - 1]);
  for (let j = 1; j < 9; j++) {
    tri(s, capA[0], capA[j], capA[j + 1], GUN, 1, [0, -0.3, 0]);
    tri(s, capB[0], capB[j], capB[j + 1], GUN, 1, [0, 0.2, 0]);
  }
  const cp = [[4.45, 0.34, 0, 0.1], [3.8, 0.7, 0.14, 0.62], [2.8, 0.88, 0.27, 0.98], [1.85, 0.84, 0.38, 0.92], [1.1, 0.6, 0.6, 0.45]];
  const arc = (r) => {
    const [z, w, y, h] = r;
    return [[w, y, z], [0.9 * w, y + 0.58 * h, z], [0.46 * w, y + h, z], [-0.46 * w, y + h, z], [-0.9 * w, y + 0.58 * h, z], [-w, y, z]];
  };
  for (let i = 0; i < cp.length - 1; i++) {
    const a = arc(cp[i]), b = arc(cp[i + 1]);
    for (let j = 0; j < 5; j++) quad(glass, a[j], a[j + 1], b[j + 1], b[j], [1, 0.63, 0.2], 0, [0, cp[i][2] - 0.4, (cp[i][0] + cp[i + 1][0]) / 2]);
    for (let j = 0; j < 6; j++) if (j !== 2 || i > 2) tube(s, a[j], b[j], 0.045, 0.045, 4, GUN, 1, false);
  }
  cp.forEach((r, i) => {
    const a = arc(r);
    for (let j = 0; j < 5; j++) tube(s, a[j], a[j + 1], i === 3 ? 0.065 : 0.045, i === 3 ? 0.065 : 0.045, 4, GUN, 1, false);
  });
  const back = arc(cp[cp.length - 1]);
  for (let j = 1; j < 5; j++) tri(s, back[0], back[j], back[j + 1], OLIVE, 0, [0, 0.6, 3]);
  box(s, [0, 0.27, 3.75], 0.85, 0.1, 0.35, DARK, 3);
  box(s, [0, 0.335, 3.72], 0.62, 0.03, 0.18, WARM, 2);
  for (const x of [-0.4, 0.4]) {
    box(s, [x, 0.55, 2.55], 0.42, 0.52, 0.14, DARK, 3);
    box(s, [x, 0.55, 2.74], 0.34, 0.34, 0.2, OLIVE_D, 0);
    tube(s, [x, 0.74, 2.76], [x, 0.99, 2.76], 0.13, 0.1, 6, DARK, 3);
    box(s, [x * 1.75, 0.42, 2.8], 0.04, 0.04, 1.5, WARM, 2);
    box(s, [x, 0.58, 1.55], 0.38, 0.4, 0.14, DARK, 3);
  }
  box(s, [0, 0.9, 0.15], 0.5, 0.16, 1.5, GUN, 1);
  for (let i = 0; i < 4; i++) box(s, [0, 0.88 - i * 0.07, -0.95 - i * 0.45], 0.34 - i * 0.05, 0.1, 0.34, OLIVE_D, 0);
  for (const x of [-1, 1]) {
    tube(s, [x * 0.9, 0.7, 1.25], [x * 0.9, 0.7, 0.05], 0.3, 0.36, 8, GUN, 1);
    tube(s, [x * 0.9, 0.7, 0.75], [x * 1.2, 0.74, 0.7], 0.22, 0.2, 8, BRONZE, 4);
    tube(s, [x * 0.95, -1.42, 2.3], [x * 0.95, -1.42, -1.1], 0.085, 0.085, 6, GUN, 1);
    tube(s, [x * 0.95, -1.42, 2.3], [x * 0.9, -1.12, 2.85], 0.085, 0.05, 6, GUN, 1);
    for (const z of [1.8, -0.6]) tube(s, [x * 0.6, -0.75, z], [x * 0.95, -1.42, z], 0.075, 0.075, 5, DARK, 3);
    box(s, [x * 1.14, -0.32, 0.9], 0.28, 0.42, 1.25, OLIVE_D, 0);
    box(s, [x * 1.17, -0.32, 1.54], 0.2, 0.28, 0.06, DARK, 3);
    for (const dz of [0, -0.6]) tube(s, [x * 0.55, 0.08, -1.55 + dz], [x * (POD_X - 0.3), POD_Y + 0.02, -2.55 + dz], 0.14, 0.11, 6, GUN, 1);
    const px = x * POD_X, py = POD_Y;
    tube(s, [px, py, -1.85], [px, py, -2.2], 0.36, 0.48, 10, GUN, 1, false);
    tube(s, [px, py, -1.97], [px, py, -1.99], 0.33, 0.33, 10, DARK, 3);
    tube(s, [px, py, -1.7], [px, py, -2], 0.02, 0.14, 8, BRONZE, 4);
    tube(s, [px, py, -2.2], [px, py, -3.45], 0.48, 0.45, 10, OLIVE, 0, false);
    for (const z of [-2.25, -2.8, -3.4]) tube(s, [px, py, z], [px, py, z - 0.14], 0.52, 0.51, 10, GUN, 1);
    tube(s, [px, py, -3.54], [px, py, NOZZLE_Z], 0.43, 0.32, 10, DARK, 3, false);
    tube(s, [px, py, -3.86], [px, py, -3.9], 0.22, 0.22, 10, [0.75, 0.3, 0.1], 2);
  }
  box(s, [0, -0.98, 2.35], 0.72, 0.3, 1.1, GUN, 1);
  box(s, [0, -0.98, 2.92], 0.56, 0.18, 0.06, DARK, 3);
  for (let i = 0; i < 6; i++) box(s, [0, -0.93 + Math.max(0, -i + 1) * 0.02, 1.4 - i * 0.42], 1 - i * 0.07, 0.08, 0.16, DARK, 3);
  for (const x of [-1, 1]) {
    fin(s, [x * 0.16, 0.34, -3.15], [x * 0.16, 0.3, -4.55], [x * 1.45, 1.55, -4.35], [x * 1.45, 1.55, -5.05], 0.09, OLIVE, 0);
    fin(s, [x * 0.16, 0.36, -3.12], [x * 0.16, 0.36, -3.34], [x * 1.45, 1.57, -4.33], [x * 1.45, 1.57, -4.53], 0.115, GUN, 1);
    fin(s, [x * 1.45, 1.55, -4.35], [x * 1.45, 1.55, -5.05], [x * 1.62, 1.71, -4.62], [x * 1.62, 1.71, -5.08], 0.07, DARK, 3);
    fin(s, [x * (POD_X + 0.42), POD_Y, -2.5], [x * (POD_X + 0.42), POD_Y, -3.55], [x * (POD_X + 0.82), POD_Y - 0.1, -3.2], [x * (POD_X + 0.82), POD_Y - 0.1, -3.7], 0.06, GUN, 1);
    tube(s, [x * 0.98, 0.68, 1.95], [x * 1.08, 0.72, 1.3], 0.04, 0.3, 8, OLIVE, 0);
    tube(s, [x * 1.08, 0.72, 0.05], [x * 0.9, 0.62, -0.9], 0.3, 0.05, 8, OLIVE_D, 0);
    tube(s, [x * 1.12, 0.66, 0.65], [x * 1.12, 0.99, 0.65], 0.24, 0.2, 10, BRONZE, 4);
  }
  fin(s, [0, 0.6, -2.2], [0, 0.34, -4.7], [0, 0.82, -3], [0, 0.46, -4.75], 0.16, GUN, 1);
  box(s, [0, 0.05, 4.78], 0.22, 0.14, 0.08, WARM, 2);
  return { solid: s, glass };
}
function buildPilot() {
  const s = soup(), c = [0.16, 0.12, 0.09];
  for (const x of [-0.13, 0.13]) tube(s, [x, 0, 0], [x * 0.8, 0.86, 0], 0.09, 0.12, 6, c, 0);
  tube(s, [0, 0.82, 0], [0, 1.45, 0], 0.2, 0.26, 8, c, 0);
  for (const x of [-1, 1]) tube(s, [x * 0.29, 1.4, 0], [x * 0.36, 0.82, 0.03], 0.08, 0.055, 6, c, 0);
  tube(s, [0, 1.47, 0], [0, 1.8, 0], 0.15, 0.11, 8, c, 0);
  return s;
}
const SEGMENTS = 5;
const LEN_OPEN = [2.15, 1.9, 1.7, 1.5, 1.15], LEN_SHUT = [1.3, 0.42, 0.38, 0.36, 0.34];
const CHORD_OPEN = [2.45, 2.12, 1.8, 1.48, 1.17, 0.78], CHORD_SHUT = [2.55, 2.2, 1.92, 1.64, 1.34, 0.8];
const THICK = [0.36, 0.29, 0.23, 0.18, 0.13, 0.075];
const SWEEP_OPEN = [0.2, 0.22, 0.24, 0.27, 0.33];
const FOIL = [[0, 0], [0.04, 0.5], [0.15, 0.82], [0.4, 0.82], [0.63, 0.55], [0.66, 0.52], [1, 0.04], [1, -0.04], [0.63, -0.22], [0.15, -0.34], [0.04, -0.26]];
const FOIL_COL = [STEEL, STEEL, OLIVE_L, OLIVE, DARK, OLIVE_D, DARK, GUN, GUN, GUN, STEEL_D];
const FOIL_KIND = [1, 1, 0, 0, 3, 0, 3, 1, 1, 1, 1];
const STRIPS = [[0, 0], [0.09, 1], [0.54, 0], [0.575, 2], [1, 0]];
const N = FOIL.length;
const SEG_TRIS = (STRIPS.length - 1) * N * 2 + (N - 2) * 2;
const TIP_TRIS = N * 2 + (N - 2);
const STRUT_TRIS = 12;
const WING_VERTS = (SEG_TRIS * SEGMENTS + TIP_TRIS + STRUT_TRIS) * 3 * 2;
class RaptorRig {
  fold = 0;
  amp = 0.24;
  freq = 0.45;
  dihedral = 0.24;
  jet = 0;
  bank = 0;
  pitch = 0;
  bobAmp = 0.18;
  bob = 0;
  phase = 0;
  time = 0;
  span = 18;
  mode = "glide";
  wingPos = new Float32Array(WING_VERTS * 3);
  wingNrm = new Float32Array(WING_VERTS * 3);
  wingCol = new Float32Array(WING_VERTS * 3);
  wingKind = new Float32Array(WING_VERTS);
  cursor = 0;
  update(dt, state = {}, snap = false) {
    this.mode = state.mode || this.mode;
    const p = PRESETS[this.mode];
    const k = (rate) => snap ? 1 : 1 - Math.exp(-rate * dt);
    const foldT = clamp01(state.fold === void 0 ? p.fold : state.fold);
    this.fold += (foldT - this.fold) * k(3.2);
    const speed = state.flapSpeed === void 0 ? 1 : Math.max(0, state.flapSpeed);
    this.freq += (p.freq * speed - this.freq) * k(3);
    this.amp += ((speed === 0 ? 0 : p.amp) - this.amp) * k(3);
    this.dihedral += (p.dihedral - this.dihedral) * k(3);
    const jetT = state.jetPower === void 0 ? p.jet * smooth(0.35, 0.85, this.fold) : clamp01(state.jetPower);
    this.jet += (jetT - this.jet) * k(jetT > this.jet ? 2.6 : 4);
    this.bank += ((state.bank || 0) - this.bank) * k(3.5);
    this.pitch += ((state.pitch === void 0 ? p.pitch : state.pitch) - this.pitch) * k(3);
    this.bobAmp += ((speed === 0 ? 0 : p.bob) - this.bobAmp) * k(3);
    this.time += dt;
    this.phase = (this.phase + dt * this.freq * Math.PI * 2) % (Math.PI * 2);
    this.bob = -Math.sin(this.phase) * this.bobAmp * (1 - this.fold);
    this.pose();
  }
  face(a, b, c, col, kind) {
    const n = norm(cross(sub(b, a), sub(c, a)));
    for (const p of [a, b, c]) {
      const i = this.cursor++;
      this.wingPos.set(p, i * 3);
      this.wingNrm.set(n, i * 3);
      this.wingCol.set(col, i * 3);
      this.wingKind[i] = kind;
    }
  }
  pose() {
    const f = this.fold, open = 1 - f, fs = open * open, ph = this.phase, A = this.amp * fs;
    const down = -Math.cos(ph);
    const stroke = Math.min(1, this.amp * 2.5) * fs;
    const camber = 0.07 + Math.max(0, down) * 0.1 * stroke;
    let maxX = 0;
    this.cursor = 0;
    for (let side = 0; side < 2; side++) {
      const sx = side === 0 ? 1 : -1;
      const at = [[sx * 1.08, 0.74, mix(1.5, 1.45, f)]];
      for (let i = 0; i < SEGMENTS; i++) {
        const yaw = mix(SWEEP_OPEN[i], 0.82, f);
        const beta = this.dihedral * (1 - 0.1 * i * open) + A * Math.sin(ph - 0.32 * i) * (0.75 + 0.13 * i);
        const len = mix(LEN_OPEN[i], LEN_SHUT[i], f);
        at.push(add(at[i], mul([sx * Math.cos(yaw) * Math.cos(beta), Math.sin(beta), -Math.sin(yaw) * Math.cos(beta)], len)));
      }
      const section = (le, chord, thick, j) => {
        const tw = (Math.max(0, -down) * 0.3 - Math.max(0, down) * 0.07) * stroke * (j / SEGMENTS);
        const aft = [0, Math.sin(tw), -Math.cos(tw)], up = [0, Math.cos(tw), Math.sin(tw)];
        return FOIL.map((q) => add(le, add(mul(aft, q[0] * chord), mul(up, q[1] * thick + 4 * q[0] * (1 - q[0]) * camber * chord * 0.6))));
      };
      const loft = (a2, b2, role) => {
        for (let k = 0; k < N; k++) {
          const n = (k + 1) % N;
          const col = role === 1 ? DARK : role === 2 ? STEEL_D : FOIL_COL[k], kind = role === 1 ? 3 : role === 2 ? 1 : FOIL_KIND[k];
          if (sx > 0) {
            this.face(a2[k], b2[k], b2[n], col, kind);
            this.face(a2[k], b2[n], a2[n], col, kind);
          } else {
            this.face(a2[k], b2[n], b2[k], col, kind);
            this.face(a2[k], a2[n], b2[n], col, kind);
          }
        }
      };
      const cap = (r, outward) => {
        for (let k = 1; k < N - 1; k++) {
          const flip = dot(cross(sub(r[k], r[0]), sub(r[k + 1], r[0])), outward) < 0;
          this.face(r[0], flip ? r[k + 1] : r[k], flip ? r[k] : r[k + 1], DARK, 3);
        }
      };
      let tip = [];
      for (let i = 0; i < SEGMENTS; i++) {
        const d2 = norm(sub(at[i + 1], at[i]));
        const c0 = mix(CHORD_OPEN[i], CHORD_SHUT[i], f), c1 = mix(CHORD_OPEN[i + 1], CHORD_SHUT[i + 1], f);
        const tuck = i === 0 ? 0 : 0.2;
        const start = sub(at[i], mul(d2, tuck));
        const shrink = i === 0 ? 1 : 0.95;
        let prev = [];
        STRIPS.forEach((st, k) => {
          const t = st[0];
          const le = lerp3(start, at[i + 1], t);
          const lift = st[1] === 1 || k + 1 < STRIPS.length && STRIPS[k + 1][1] === 1 ? 1.08 : 1;
          const ring = section(add(le, [0, 0, -(1 - t) * (1 - shrink) * c0 * 0.5]), mix(c0 * shrink, c1, t), mix(THICK[i] * (i === 0 ? 1 : 0.86), THICK[i + 1], t) * lift, i + t);
          if (k === 0) cap(ring, mul(d2, -1));
          else loft(prev, ring, st[1]);
          prev = ring;
        });
        tip = prev;
        for (const p of tip) maxX = Math.max(maxX, Math.abs(p[0]));
      }
      const c5 = mix(CHORD_OPEN[5], CHORD_SHUT[5], f);
      const end = add(at[5], add(mul(norm(sub(at[5], at[4])), mix(0.55, 0.3, f)), [0, 0, -c5 * 0.55]));
      const point = section(end, c5 * 0.42, 0.02, SEGMENTS);
      loft(tip, point, 0);
      cap(point, sub(at[5], at[4]));
      for (const p of point) maxX = Math.max(maxX, Math.abs(p[0]));
      const a = [sx * 1, 0.3, 0.2], b = add(lerp3(at[0], at[1], 0.7), [0, -0.05, -0.75]);
      const d = norm(sub(b, a)), u = norm(cross([0, 1, 0], d)), v = cross(d, u);
      for (let k = 0; k < 6; k++) {
        const r = (p, q) => add(p, add(mul(u, Math.cos(q * Math.PI / 3) * 0.065), mul(v, Math.sin(q * Math.PI / 3) * 0.065)));
        this.face(r(a, k), r(a, k + 1), r(b, k + 1), STEEL, 1);
        this.face(r(a, k), r(b, k + 1), r(b, k), STEEL, 1);
      }
    }
    this.span = maxX * 2;
  }
}
function buildFlames() {
  const pos = [], tt = [], layer = [];
  const prof = [[0, 1], [0.18, 1.15], [0.45, 0.8], [0.72, 0.45], [1, 0.02]];
  for (const x of [-POD_X, POD_X]) for (let l = 0; l < 2; l++) {
    const len = l ? 2.4 : 4.8, rad = l ? 0.2 : 0.4, seg = 10;
    for (let i = 0; i < prof.length - 1; i++) for (let j = 0; j < seg; j++) {
      const v = (a, b) => {
        const th = b / seg * Math.PI * 2;
        pos.push(x + Math.cos(th) * rad * prof[a][1], POD_Y + Math.sin(th) * rad * prof[a][1], -len * prof[a][0]);
        tt.push(prof[a][0]);
        layer.push(l);
      };
      v(i, j);
      v(i + 1, j);
      v(i + 1, j + 1);
      v(i, j);
      v(i + 1, j + 1);
      v(i, j + 1);
    }
  }
  return { pos, t: tt, layer };
}
const TRAIL_COUNT = 160;
const DUST_COUNT = 240;
const PARTICLE_COUNT = TRAIL_COUNT + DUST_COUNT;
const rnd = (i, k) => {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
function updateParticles(data, time, jet, wash, groundY, nozzleY) {
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const o = i * 5;
    if (i < TRAIL_COUNT) {
      const age = (rnd(i, 1) + time * (1.3 + rnd(i, 2) * 0.5)) % 1, sx = i % 2 ? POD_X : -POD_X;
      data[o] = sx + (rnd(i, 3) - 0.5) * age * 2.2;
      data[o + 1] = nozzleY + (rnd(i, 4) - 0.5) * age * 1.8 + age * 0.6;
      data[o + 2] = NOZZLE_Z - 1.6 - age * 17;
      data[o + 3] = 0.3 + age * 1.8;
      data[o + 4] = jet * (1 - age) * smooth(0, 0.3, age) * 0.16;
    } else {
      const age = (rnd(i, 1) + time * (0.45 + rnd(i, 2) * 0.35)) % 1;
      const th = rnd(i, 3) * Math.PI * 2 + age * 1.8, r = 1.2 + age * (6 + rnd(i, 4) * 5);
      data[o] = Math.cos(th) * r;
      data[o + 1] = groundY + 0.2 + age * age * (0.6 + rnd(i, 5) * 2.6);
      data[o + 2] = Math.sin(th) * r;
      data[o + 3] = 0.7 + age * 2.6;
      data[o + 4] = wash * Math.sin(Math.PI * age) * 0.34;
    }
  }
}

/* softer than a true sRGB decode (2.2): keeps the olive and steel readable under the game's 1.4 sun / 0.6 hemisphere */
const lin = (a) => a.map((v) => Math.pow(v, 1.5));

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

/**
 * Raptor Scout ornithopter. Nose is +Z, up is +Y (same forward convention as Spice Jam players).
 * Metres; the lowest skid point is at y = -1.5 (GEAR_Y).
 * Move/yaw the returned group yourself; bank, pitch and wing-beat bob are applied to an inner node.
 *
 * options: { shadows = true, particles = true, mode = "glide" }
 * state:   { mode: "glide"|"jet"|"hover"|"landed", fold 0..1, flapSpeed (multiplier, 1 = default),
 *            bank (rad, + = right wing down), pitch (rad, + = nose up), jetPower 0..1,
 *            altitude (m from group origin to ground, for rotor-wash dust) }
 * Every state field is re-read each call: omit fold/jetPower/pitch to follow the mode's defaults.
 */
export function createRaptorScout(THREE, options = {}) {
  const shadows = options.shadows !== false;
  const rig = new RaptorRig();
  const group = new THREE.Group();
  group.name = "RaptorScout";
  const body = new THREE.Group();
  body.rotation.order = "YXZ";
  group.add(body);
  const disposables = [];
  const keep = (x) => (disposables.push(x), x);
  const shadowed = (m) => { m.castShadow = shadows; m.receiveShadow = shadows; return m; };

  const hull = buildHull();
  const hullMat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.12, flatShading: true }));
  const fuselage = shadowed(new THREE.Mesh(keep(soupGeometry(THREE, hull.solid, (k) => k !== 2)), hullMat));
  body.add(fuselage);
  body.add(new THREE.Mesh(keep(soupGeometry(THREE, hull.solid, (k) => k === 2)), keep(new THREE.MeshBasicMaterial({ vertexColors: true }))));
  const glass = new THREE.Mesh(keep(soupGeometry(THREE, hull.glass)), keep(new THREE.MeshStandardMaterial({
    color: 0xd98a22, emissive: 0x5a2c00, emissiveIntensity: 0.55, roughness: 0.08, metalness: 0.4,
    transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, flatShading: true })));
  glass.renderOrder = 2;
  body.add(glass);

  rig.update(0, { mode: options.mode || "glide" }, true);
  /* both wings are one dynamic mesh (one draw call) */
  const wingGeo = keep(new THREE.BufferGeometry());
  const dynamic = (array) => new THREE.BufferAttribute(array, 3).setUsage(THREE.DynamicDrawUsage);
  wingGeo.setAttribute("position", dynamic(rig.wingPos));
  wingGeo.setAttribute("normal", dynamic(rig.wingNrm));
  const wingColors = new Float32Array(rig.wingCol.length);
  for (let i = 0; i < wingColors.length; i++) wingColors[i] = Math.pow(rig.wingCol[i], 1.5);
  wingGeo.setAttribute("color", new THREE.BufferAttribute(wingColors, 3));
  const wings = new THREE.Mesh(wingGeo, keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.18, flatShading: true })));
  wings.name = "wings";
  wings.frustumCulled = false; /* vertices move every frame */
  body.add(shadowed(wings));

  const fl = buildFlames();
  const flameGeo = keep(new THREE.BufferGeometry());
  flameGeo.setAttribute("position", new THREE.Float32BufferAttribute(fl.pos, 3));
  flameGeo.setAttribute("aT", new THREE.Float32BufferAttribute(fl.t, 1));
  flameGeo.setAttribute("aLayer", new THREE.Float32BufferAttribute(fl.layer, 1));
  const flameMat = keep(new THREE.ShaderMaterial({
    uniforms: { uPower: { value: 0 }, uTime: { value: 0 },
      uExhaust: { value: new THREE.Color(options.exhaustColor ?? 0xffffff).convertLinearToSRGB() } },
    vertexShader: `attribute float aT; attribute float aLayer; uniform float uTime; varying float vT; varying float vL;
      void main(){ vT=aT; vL=aLayer; vec3 p=position; p.x+=sin(uTime*47.0+p.z*5.0)*0.04*aT; p.y+=cos(uTime*39.0+p.z*4.0)*0.04*aT;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0); }`,
    fragmentShader: `uniform float uPower; uniform float uTime; uniform vec3 uExhaust; varying float vT; varying float vL;
      void main(){ vec3 hot=mix(vec3(0.55,0.75,1.0),vec3(0.15,0.35,1.0),smoothstep(0.0,0.6,vT));
      vec3 outer=mix(vec3(0.45,0.55,1.0),vec3(1.0,0.42,0.06),smoothstep(0.05,0.45,vT));
      vec3 c=mix(outer,hot,vL); float a=pow(1.0-vT,1.3)*uPower*(0.85+0.15*sin(vT*26.0-uTime*55.0))*mix(0.55,0.9,vL);
      ${options.exhaustColor == null ? "" : "c = uExhaust * mix(.65,.92,vL);"}
      gl_FragColor=vec4(c*a*1.35,a*0.75); }`,
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide }));
  const flames = new THREE.Mesh(flameGeo, flameMat);
  flames.position.z = NOZZLE_Z;
  flames.frustumCulled = false;
  body.add(flames);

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
      void main(){ vA=aAlpha; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=min(96.0,aSize*uScale/max(1.0,-mv.z)); gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 uColor; varying float vA;
      void main(){ float d=length(gl_PointCoord-0.5)*2.0; float a=vA*smoothstep(1.0,0.2,d); if(a<0.004) discard; gl_FragColor=vec4(uColor,a);
      #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false }));
  const points = new THREE.Points(pGeo, pMat);
  points.frustumCulled = false;
  const size = new THREE.Vector2();
  points.onBeforeRender = (renderer, scene, camera) => {
    renderer.getDrawingBufferSize(size);
    pMat.uniforms.uScale.value = size.y * 0.5 * camera.projectionMatrix.elements[5];
  };
  if (options.particles !== false) group.add(points);

  let washLevel = 0;
  function update(dt, state = {}) {
    dt = Math.min(Math.max(dt || 0, 0), 0.1);
    rig.update(dt, state);
    body.position.y = rig.bob;
    body.rotation.set(-rig.pitch, 0, rig.bank);
    wingGeo.attributes.position.needsUpdate = true;
    wingGeo.attributes.normal.needsUpdate = true;
    flames.visible = rig.jet > 0.01;
    flames.scale.set(0.75 + 0.25 * rig.jet, 0.75 + 0.25 * rig.jet, Math.max(0.01, rig.jet * (0.94 + 0.06 * Math.sin(rig.time * 41))));
    flames.position.y = POD_Y * (1 - flames.scale.y);
    flameMat.uniforms.uPower.value = rig.jet;
    flameMat.uniforms.uTime.value = rig.time;
    const altitude = state.altitude === undefined ? PRESETS[rig.mode].alt : state.altitude;
    washLevel += ((rig.mode === "hover" && altitude < 14 ? 1 : 0) - washLevel) * (1 - Math.exp(-2.5 * dt));
    if (options.particles !== false) {
      updateParticles(pData, rig.time, rig.jet, washLevel, -altitude, POD_Y);
      pBuffer.needsUpdate = true;
      points.visible = rig.jet > 0.01 || washLevel > 0.01;
    }
  }

  function getStats() {
    let triangles = 0, drawCalls = 0;
    group.traverse((o) => {
      if (!o.isMesh && !o.isPoints) return;
      if (!o.visible) return;
      drawCalls++;
      if (o.isMesh) {
        const g = o.geometry;
        triangles += ((g.index ? g.index.count : g.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1);
      }
    });
    return { mode: rig.mode, fold: rig.fold, wingspan: rig.span, jetPower: rig.jet, triangles, drawCalls };
  }

  function dispose() {
    disposables.forEach((d) => d.dispose());
  }

  update(0, { mode: options.mode || "glide" });
  // Only rigid surfaces carry a player. Wings, particles and the pilot move independently.
  return { group, body, update, getStats, dispose, hullMeshes: [fuselage, glass] };
}
