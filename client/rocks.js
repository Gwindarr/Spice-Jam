// Spice Jam rock system. Drop-in ES module; needs only the "three" import-map entry the game already has.
import * as THREE from "three";

function rngFrom(seed) {
  let s = seed >>> 0;
  return () => {
    s = s + 1831565813 | 0;
    let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}
function smooth(t) {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}
function hash3(x, y, z, s) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(s, 1103515245);
  h = Math.imul(h ^ h >>> 13, 1274126177);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
}
function noise3(x, y, z, s) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = smooth(x - ix), fy = smooth(y - iy), fz = smooth(z - iz);
  const l = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(ix + dx, iy + dy, iz + dz, s);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), fx), l(c(0, 1, 0), c(1, 1, 0), fx), fy),
    l(l(c(0, 0, 1), c(1, 0, 1), fx), l(c(0, 1, 1), c(1, 1, 1), fx), fy),
    fz
  ) * 2 - 1;
}
function makeStrata(seed) {
  const r = rngFrom(seed ^ 334458);
  const out = [];
  let y = -6;
  let hard = 0.5;
  while (y < 150) {
    const h = 1.3 + r() * r() * 5.2;
    hard = r() < 0.5 ? 0.72 + r() * 0.28 : r() * 0.42;
    out.push({ y0: y, y1: y + h, hard });
    y += h;
  }
  return out;
}
function hardnessAt(strata, y) {
  for (const l of strata) if (y < l.y1) return l.hard;
  return 0.5;
}
function pushTri(out, a, b, c, ao, ground) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz);
  if (len < 1e-6) return;
  nx /= len;
  ny /= len;
  nz /= len;
  const pts = [a, b, c];
  for (let i = 0; i < 3; i += 1) {
    const p = pts[i];
    out.pos.push(p[0], p[1], p[2]);
    out.nrm.push(nx, ny, nz);
    out.dat.push(ao[i], p[1] - ground(p[0], p[2]));
  }
}
function bridge(out, lo, hi, ground) {
  const n = lo.p.length;
  for (let i = 0; i < n; i += 1) {
    const j = (i + 1) % n;
    const a = lo.p[i], b = lo.p[j], c = hi.p[j], d = hi.p[i];
    const aa = lo.ao[i], ab = lo.ao[j], ac = hi.ao[j], ad = hi.ao[i];
    if ((i & 1) === 0) {
      pushTri(out, a, c, b, [aa, ac, ab], ground);
      pushTri(out, a, d, c, [aa, ad, ac], ground);
    } else {
      pushTri(out, a, d, b, [aa, ad, ab], ground);
      pushTri(out, b, d, c, [ab, ad, ac], ground);
    }
  }
}
function cap(out, ring, lift, ground) {
  const n = ring.p.length;
  let cx = 0, cy = 0, cz = 0;
  for (const p of ring.p) {
    cx += p[0] / n;
    cy += p[1] / n;
    cz += p[2] / n;
  }
  const inner = { p: ring.p.map((p) => [cx + (p[0] - cx) * 0.55, p[1] + lift * 0.6 + noise3(p[0] * 0.2, 0, p[2] * 0.2, 9) * Math.min(1.2, lift), cz + (p[2] - cz) * 0.55]), ao: ring.p.map(() => 1) };
  bridge(out, ring, inner, ground);
  const c = [cx, cy + lift, cz];
  for (let i = 0; i < n; i += 1) pushTri(out, inner.p[i], c, inner.p[(i + 1) % n], [1, 1, 1], ground);
}
function lowest(ground, x, z, r) {
  let m = ground(x, z);
  for (let i = 0; i < 12; i += 1) m = Math.min(m, ground(x + Math.cos(i * 0.5236) * r, z + Math.sin(i * 0.5236) * r));
  return m;
}
function loft(out, s, strata, erosion, ground) {
  const sides = clamp(Math.round((s.rx + s.rz) * 1.7), 16, 72);
  const top = s.base + s.height;
  const ys = [{ y: s.base, hard: 0.6 }];
  for (const l of strata) {
    if (l.y1 <= s.base || l.y0 >= top) continue;
    const a = Math.max(l.y0, s.base), b = Math.min(l.y1, top);
    if (b - a < 0.35) continue;
    const e = Math.min(0.22, (b - a) * 0.18);
    ys.push({ y: a + e, hard: l.hard });
    if (b - a > 3.2) ys.push({ y: (a + b) / 2, hard: l.hard });
    ys.push({ y: b - e, hard: l.hard });
  }
  ys.push({ y: top, hard: 0.7 });
  const cy = Math.cos(s.yaw), sy = Math.sin(s.yaw);
  const flute = s.flute ?? 1;
  let prev = null;
  for (let k = 0; k < ys.length; k += 1) {
    const row = ys[k];
    const t = clamp((row.y - s.base) / s.height, 0, 1);
    const ring = { p: [], ao: [] };
    for (let i = 0; i < sides; i += 1) {
      const a = i / sides * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const big = noise3(ca * 1.6 + 7, row.y * 0.055, sa * 1.6, s.seed);
      const mid = noise3(ca * 4.2, row.y * 0.11, sa * 4.2, s.seed + 1);
      const fine = noise3(ca * 11, row.y * 0.5, sa * 11, s.seed + 2);
      const jn = noise3(ca * 5.5, row.y * 0.012, sa * 5.5, s.seed + 3);
      const groove = Math.pow(1 - Math.min(1, Math.abs(jn) * 3.2), 3) * flute;
      const ledge = (row.hard - 0.5) * (0.03 + erosion * 0.17) * (1 + noise3(ca * 2.3, row.y * 0.09, sa * 2.3, s.seed + 7));
      const notch = Math.exp(-Math.pow((row.y - ground(s.x, s.z) - 3.2) / 2.6, 2)) * erosion * 0.2;
      const m = Math.max(0.12, s.profile(t) * (1 + big * 0.4 + mid * 0.17 + fine * 0.035 + ledge - groove * (0.1 + erosion * 0.1) - notch));
      const lx = ca * s.rx * m, lz = sa * s.rz * m;
      const jag = (s.jag ?? 0) * smooth((t - 0.72) / 0.28) * noise3(ca * 3.1, 3.3, sa * 3.1, s.seed + 4);
      const lean = s.lean ?? [0, 0];
      ring.p.push([s.x + lx * cy - lz * sy + lean[0] * t * t, row.y + jag, s.z + lx * sy + lz * cy + lean[1] * t * t]);
      ring.ao.push(clamp(0.86 + ledge * 1.8 - groove * 0.45 - notch * 1.6 + mid * 0.12, 0.35, 1));
    }
    if (prev) bridge(out, prev, ring, ground);
    prev = ring;
  }
  if (prev) cap(out, prev, s.lift ?? 1.2, ground);
}
function archSpan(out, baseY, span, height, thick, depth, yaw, seed, strata, erosion, ground) {
  const along = 72, around = 34;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const curve = (t) => {
    const u = 2 * t - 1;
    return [u * span * (1 + 0.05 * Math.sin(u * 5 + seed)), height * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 2.6)), 0.62) + Math.sin(u * 2.4 + seed) * height * 0.035 - 1];
  };
  let prev = null;
  for (let k = 0; k <= along; k += 1) {
    const t = k / along;
    const p = curve(t), a = curve(Math.max(0, t - 6e-3)), b = curve(Math.min(1, t + 6e-3));
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl;
    ty /= tl;
    const nx = -ty, ny = tx;
    const end = Math.pow(Math.abs(2 * t - 1), 2.2);
    const th = thick * (1 + end * 1.05) * (1 + 0.22 * noise3(t * 6, 1.7, 0, seed));
    const wd = depth * (0.82 + end * 0.75) * (1 + 0.25 * noise3(t * 5, 4.1, 0, seed));
    const ring = { p: [], ao: [] };
    for (let i = 0; i < around; i += 1) {
      const q = i / around * Math.PI * 2;
      const c = Math.cos(q), s = Math.sin(q);
      const sc = Math.sign(c) * Math.pow(Math.abs(c), 0.62), ss = Math.sign(s) * Math.pow(Math.abs(s), 0.62);
      const bx = p[0] + nx * sc * th, by = p[1] + ny * sc * th, bz = ss * wd;
      const wy = by + baseY;
      const n = noise3(bx * 0.11, by * 0.08, bz * 0.11, seed + 5);
      const f = noise3(bx * 0.34, by * 0.5, bz * 0.34, seed + 6);
      const ledge = (hardnessAt(strata, wy) - 0.5) * (0.07 + erosion * 0.3);
      const m = 1 + n * 0.28 + f * 0.09 + ledge;
      const x = p[0] + nx * sc * th * m, y = p[1] + ny * sc * th * m, z = ss * wd * m;
      ring.p.push([x * cy + z * sy, y + baseY, x * sy - z * cy]);
      ring.ao.push(clamp((sc < 0 ? 0.68 : 0.95) + ledge * 1.4 + f * 0.1, 0.4, 1));
    }
    if (prev) bridge(out, prev, ring, ground);
    prev = ring;
  }
}
function scatter(list, r, count, cx, cz, r0, r1, size, ground) {
  const n = Math.ceil(count * clamp(size / 3, 0.3, 1));
  for (let i = 0; i < n; i += 1) {
    const a = r() * Math.PI * 2;
    const f = r();
    const d = r0 + (r1 - r0) * f * f;
    const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    const s = Math.max(0.35, size * (1 - f * 0.75) * (0.25 + r() * r() * 1.1));
    list.push({ x, z, y: ground(x, z) + s * 0.12, sx: s * (0.8 + r() * 0.6), sy: s * (0.45 + r() * 0.45), sz: s * (0.8 + r() * 0.6), yaw: r() * 6.283, variant: r() < 0.55 ? 0 : 1 });
  }
}
function buildFormation(kind, p, ground) {
  const out = { pos: [], nrm: [], dat: [] };
  const boulders = [];
  const footings = [];
  const r = rngFrom(p.seed ^ kind.length * 977 + kind.charCodeAt(0));
  const strata = makeStrata(p.seed);
  const R = p.radius, H = p.heightScale, E = p.erosion;
  const k = R / 39;
  const yaw = p.facing + (r() - 0.5) * 0.4;
  const at = (ang, d) => [Math.cos(ang) * d, Math.sin(ang) * d];
  const tower = (x, z, h, rx, rz, ry, profile, jag, lean, lift) => {
    const g = ground(x, z), low = lowest(ground, x, z, Math.max(rx, rz) * 1.6) - 3;
    loft(out, { x, z, base: low, height: g + h - low, rx, rz, yaw: ry, profile, jag, lean, lift, seed: Math.floor(r() * 1e6) }, strata, E, ground);
    footings.push({ x, z, r: Math.max(rx, rz) * 1.15, h: Math.min(4, 1.2 + h * 0.035) });
  };
  const buttress = (t) => 1.32 - 0.5 * smooth(t / 0.3) - 0.17 * smooth((t - 0.45) / 0.5) + 0.12 * Math.exp(-Math.pow((t - 0.86) / 0.08, 2));
  const fin = (t) => 1.42 - 0.55 * smooth(t / 0.22) - 0.2 * t - 0.28 * smooth((t - 0.86) / 0.14) + 0.16 * Math.exp(-Math.pow((t - 0.8) / 0.07, 2));
  const arch = (ox, oz, span, height, ry, thickMul) => {
    const c = Math.cos(ry), s = Math.sin(ry);
    const shifted = (x, z) => ground(x + ox, z + oz);
    const start = out.pos.length;
    const base = ground(ox, oz);
    archSpan(out, base, span, height, height * 0.135 * thickMul, span * 0.23 * thickMul, ry, p.seed + 3, strata, E, shifted);
    for (let i = start; i < out.pos.length; i += 3) {
      out.pos[i] = out.pos[i] + ox;
      out.pos[i + 2] = out.pos[i + 2] + oz;
    }
    for (const side of [-1, 1]) {
      const x = ox + c * span * side, z = oz + s * span * side;
      tower(x, z, Math.max(height * 0.45, base + height * (side < 0 ? 0.78 : 0.6) - ground(x, z)), span * 0.32, span * 0.37, ry + r() * 0.4, buttress, height * 0.09, [-c * side * 1.5 * k, -s * side * 1.5 * k], 2);
      tower(x + c * side * span * 0.12 - s * span * 0.3, z + s * side * span * 0.12 + c * span * 0.3, height * 0.36, span * 0.14, span * 0.17, r() * 3, fin, 3 * k, [0, 0], 1.5);
      scatter(boulders, r, 26, x, z, span * 0.26, span * 0.55, 3.6 * k, ground);
    }
  };
  const spires = (ox, oz, spread, main, count) => {
    const strike = yaw + 0.6;
    for (let i = 0; i < count; i += 1) {
      const a = strike + (i % 2 === 0 ? 0 : Math.PI) + (r() - 0.5) * 1.5;
      const d = i === 0 ? 0 : spread * (0.3 + 0.7 * (i / count));
      const h = main * (i === 0 ? 1 : i < 4 ? 0.52 + r() * 0.22 : 0.16 + r() * 0.24);
      const w = (i === 0 ? 0.2 : i < 4 ? 0.15 : 0.1) * spread * (0.85 + r() * 0.35);
      const [x, z] = at(a, d);
      tower(ox + x, oz + z, h, w * 1.3, w * 0.72, strike + (r() - 0.5) * 0.35, fin, h * 0.1, [(r() - 0.5) * h * 0.08, (r() - 0.5) * h * 0.08], 2 + r() * 3);
      scatter(boulders, r, i < 4 ? 16 : 5, ox + x, oz + z, w, w + 9 * k, i < 4 ? 3 * k : 1.8 * k, ground);
    }
  };
  const mesa = (ox, oz, rad, h, ramp) => {
    const cliff = (t) => 1.12 - 0.2 * smooth(t / 0.3) - 0.05 * t + 0.09 * smooth((t - 0.8) / 0.2);
    const g = ground(ox, oz);
    const h1 = h * 0.4, h2 = h * 0.35, h3 = h * 0.25;
    const first = out.pos.length;
    const low = lowest(ground, ox, oz, rad * 1.35) - 3;
    loft(out, { x: ox, z: oz, base: low, height: g + h1 - low, rx: rad, rz: rad * 0.8, yaw, profile: cliff, lift: 0.5, seed: p.seed + 11 }, strata, E, ground);
    const bins = 48, face = new Array(bins).fill(0), rim = new Array(bins).fill(0);
    for (let i = first; i < out.pos.length; i += 3) {
      const dx = out.pos[i] - ox, dz = out.pos[i + 2] - oz, d = Math.hypot(dx, dz);
      const b = Math.floor((Math.atan2(dz, dx) / (Math.PI * 2) + 1) % 1 * bins) % bins;
      face[b] = Math.max(face[b], d);
      const y = out.pos[i + 1];
      if (y > g + h1 - 1.2 && y < g + h1 + 0.4) rim[b] = Math.max(rim[b], d);
    }
    const around = (list, a) => {
      const b = Math.floor((a / (Math.PI * 2) % 1 + 1) % 1 * bins);
      let m = 0;
      for (let o = -2; o <= 2; o += 1) m = Math.max(m, list[(b + o + bins) % bins]);
      return m || rad;
    };
    loft(out, { x: ox - rad * 0.18, z: oz + rad * 0.12, base: g + h1 - 2, height: h2 + 2, rx: rad * 0.64, rz: rad * 0.56, yaw: yaw + 0.3, profile: cliff, jag: 1.2, lift: 0.6, seed: p.seed + 12 }, strata, E, ground);
    loft(out, { x: ox - rad * 0.3, z: oz + rad * 0.2, base: g + h1 + h2 - 2, height: h3 + 2, rx: rad * 0.34, rz: rad * 0.24, yaw: yaw + 0.5, profile: cliff, jag: h3 * 0.45, lift: 1.5, seed: p.seed + 13 }, strata, E, ground);
    for (let i = 0; i < 6; i += 1) {
      const u = (i - 2.5) / 2.5;
      const x = ox - rad * 0.3 + Math.cos(yaw + 0.5) * u * rad * 0.34, z = oz + rad * 0.2 + Math.sin(yaw + 0.5) * u * rad * 0.34;
      loft(out, { x, z, base: g + h1 + h2 - 1, height: h3 * (0.55 + r() * 0.95) * (1 - Math.abs(u) * 0.35), rx: rad * 0.085, rz: rad * 0.055, yaw: yaw + 0.5, profile: fin, jag: 2, lift: 2.2, seed: p.seed + 20 + i }, strata, E, ground);
    }
    for (let i = 0; i < 4; i += 1) {
      const a = yaw + 3.4 + i * 0.75 + (r() - 0.5) * 0.3;
      const x = ox + Math.cos(a) * rad * 0.9, z = oz + Math.sin(a) * rad * 0.9;
      tower(x, z, h * (0.22 + r() * 0.42), rad * (0.2 + r() * 0.1), rad * (0.1 + r() * 0.06), a + Math.PI / 2, fin, 3, [0, 0], 1.4);
    }
    footings.push({ x: ox, z: oz, r: rad * 1.08, h: 2.6 });
    scatter(boulders, r, 90, ox, oz, rad * 1.02, rad * 1.24, 3.6 * k, ground);
    if (!ramp) return;
    const n = 44, a0 = yaw + 1.2, sweep = Math.min(2.6, 0.9 + h1 / 7), w = Math.max(3.2, rad * 0.15);
    const rows = [];
    for (let i = 0; i <= n; i += 1) {
      const t = i / n, a = a0 + sweep * t;
      const outer = around(face, a), lip = around(rim, a);
      const end = smooth((t - 0.82) / 0.18);
      const ri = (outer - 2) * (1 - end) + (lip - 6) * end;
      const ro = Math.min(R - 2.5, outer + w * (1 - 0.3 * end));
      const c = Math.cos(a), s = Math.sin(a);
      const xo = ox + c * ro, zo = oz + s * ro;
      const y = ground(xo, zo) * (1 - t) + (g + h1 + 0.3) * t - 0.15 * (1 - t);
      const jitter = noise3(t * 6, 0, 0, p.seed + 30) * 0.5;
      rows.push([
        [ox + c * ri, y, oz + s * ri],
        [xo + c * jitter, y - 0.1, zo + s * jitter],
        [ox + c * (ro + 1.6 + jitter), ground(xo, zo) - 3, oz + s * (ro + 1.6 + jitter)]
      ]);
    }
    for (let i = 0; i < n; i += 1) {
      const A = rows[i], B = rows[i + 1];
      for (let j = 0; j < 2; j += 1) {
        const ao = j === 0 ? [0.95, 0.95, 0.95] : [0.8, 0.55, 0.8];
        pushTri(out, A[j], B[j], B[j + 1], ao, ground);
        pushTri(out, A[j], B[j + 1], A[j + 1], ao, ground);
      }
    }
  };
  // A long ridge of overlapping fins lying along `facing`, bowed a little, highest in the middle.
  const wall = () => {
    const half = R * 0.84, n = 9, main = 50 * k * H;
    for (let i = 0; i < n; i += 1) {
      const u = (i / (n - 1)) * 2 - 1;
      const [ax, az] = at(p.facing, u * half);
      const [bx, bz] = at(p.facing - Math.PI / 2, (1 - u * u) * R * 0.1);
      const h = main * (0.45 + 0.55 * (1 - u * u)) * (0.7 + r() * 0.6);
      tower(ax + bx, az + bz, h, half / n * 1.7, R * 0.1 * (0.8 + r() * 0.5), p.facing + (r() - 0.5) * 0.2, buttress, h * 0.09, [0, 0], 1.6);
    }
    scatter(boulders, r, 70, 0, 0, R * 0.15, R * 0.9, 3 * k, ground);
  };
  // Cliffs round three sides of a hollow that opens toward `facing`.
  const horseshoe = () => {
    const n = 10, gap = 0.95, ring = R * 0.66, main = 44 * k * H;
    for (let i = 0; i < n; i += 1) {
      const a = p.facing + gap + (i / (n - 1)) * (Math.PI * 2 - gap * 2);
      const [x, z] = at(a, ring);
      const back = 1 - Math.abs(i / (n - 1) - 0.5) * 0.9; // tallest at the back of the hollow
      const h = main * back * (0.75 + r() * 0.45);
      tower(x, z, h, ring * 0.44, R * 0.13 * (0.85 + r() * 0.4), a + Math.PI / 2, buttress, h * 0.08, [0, 0], 1.5);
    }
    scatter(boulders, r, 50, 0, 0, R * 0.78, R * 0.95, 2.8 * k, ground);
  };
  // One great needle with a few small ones at its foot.
  const pinnacle = () => {
    const h = 96 * k * H;
    tower(0, 0, h, R * 0.2, R * 0.16, yaw, fin, h * 0.05, [(r() - 0.5) * h * 0.06, (r() - 0.5) * h * 0.06], 3);
    for (let i = 0; i < 3; i += 1) {
      const [x, z] = at(yaw + i * 2.1 + r(), R * (0.3 + r() * 0.2));
      tower(x, z, h * (0.14 + r() * 0.16), R * 0.09, R * 0.07, r() * 3, fin, 2 * k, [0, 0], 2);
    }
    scatter(boulders, r, 30, 0, 0, R * 0.25, R * 0.9, 2.6 * k, ground);
  };
  // A scatter of balanced columns: narrow necks under wide caps, every one a different height.
  const stacks = () => {
    const hoodoo = (t) => 1.25 - 0.62 * smooth(t / 0.45) + 0.6 * Math.exp(-Math.pow((t - 0.84) / 0.1, 2)) - 0.35 * smooth((t - 0.93) / 0.07);
    const n = 7 + Math.floor(r() * 4);
    for (let i = 0; i < n; i += 1) {
      const [x, z] = at(r() * Math.PI * 2, R * (i === 0 ? 0 : 0.22 + r() * 0.55));
      const w = R * (0.075 + r() * 0.06), h = k * H * (16 + r() * 34);
      tower(x, z, h, w, w * (0.75 + r() * 0.3), r() * 3, hoodoo, h * 0.03, [(r() - 0.5) * 2 * k, (r() - 0.5) * 2 * k], 0.8);
    }
    scatter(boulders, r, 44, 0, 0, R * 0.2, R * 0.92, 2.6 * k, ground);
  };
  if (kind === "wall") wall();
  else if (kind === "horseshoe") horseshoe();
  else if (kind === "pinnacle") pinnacle();
  else if (kind === "stacks") stacks();
  else if (kind === "arch") {
    arch(0, 0, 25 * k, 34 * k * H, yaw + Math.PI / 2, 1);
    scatter(boulders, r, 40, 0, 0, R * 0.62, R * 0.93, 2.6 * k, ground);
  } else if (kind === "mesa") {
    mesa(0, 0, R * 0.66, 33 * k * H, true);
  } else if (kind === "spires") {
    spires(0, 0, R * 0.7, 74 * k * H, 9);
    scatter(boulders, r, 36, 0, 0, R * 0.35, R * 0.93, 2.4 * k, ground);
  } else {
    const [mx, mz] = at(yaw + 1.5, R * 0.34);
    mesa(mx, mz, R * 0.43, 34 * k * H, false);
    const [sx, sz] = at(yaw + 3.75, R * 0.52);
    spires(sx, sz, R * 0.36, 66 * k * H, 6);
    const [ax, az] = at(yaw - 0.55, R * 0.48);
    arch(ax, az, R * 0.33, 30 * k * H, yaw - 0.25 + Math.PI / 2, 1.05);
    scatter(boulders, r, 110, 0, 0, R * 0.55, R * 0.95, 3.4 * k, ground);
  }
  const limit = R - 0.3;
  let maxHeight = 0;
  for (let i = 0; i < out.pos.length; i += 3) {
    const x = out.pos[i], z = out.pos[i + 2], d = Math.hypot(x, z);
    if (d > limit) {
      out.pos[i] = x * limit / d;
      out.pos[i + 2] = z * limit / d;
    }
    maxHeight = Math.max(maxHeight, out.pos[i + 1]);
  }
  for (const b of boulders) {
    const d = Math.hypot(b.x, b.z), m = R - Math.max(b.sx, b.sz) * 1.25;
    if (d > m) {
      b.x = b.x * m / d;
      b.z = b.z * m / d;
      b.y = ground(b.x, b.z) + b.sy * 0.12;
    }
  }
  const open = kind === "mesa" || kind === "horseshoe" ? 0 : 7 * k;
  return { solid: out, boulders: boulders.filter((b) => Math.hypot(b.x, b.z) >= open), footings, maxHeight };
}
function driftHeight(footings, amount, x, z) {
  let h = 0;
  for (const f of footings) {
    const dx = x - f.x, dz = z - f.z;
    const lee = dx > 0 ? 1 + Math.min(1, dx / (f.r + 1)) * 0.9 : 1;
    const d = Math.hypot(dx / lee, dz);
    h = Math.max(h, f.h * amount * Math.exp(-Math.pow(Math.max(0, d - f.r * 0.8) / (f.r * 0.45 + 2), 2)));
  }
  return h;
}
function boulderSoup(variant) {
  const out = { pos: [], nrm: [], dat: [] };
  const t = (1 + Math.sqrt(5)) / 2;
  const raw = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  const faces = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
  const shape = (v) => {
    const l = Math.hypot(v[0], v[1], v[2]);
    const x = v[0] / l, y = v[1] / l, z = v[2] / l;
    const m = 1 + noise3(x * 1.7, y * 1.7, z * 1.7, 71 + variant * 13) * 0.5;
    const box = (q) => clamp(q * m, -0.82, 0.82);
    return [box(x), clamp(y * m, -0.7, 0.62), box(z)];
  };
  const mid = (a, b) => {
    const l = Math.hypot(a[0] + b[0], a[1] + b[1], a[2] + b[2]) / Math.hypot(...a);
    return [(a[0] + b[0]) / l, (a[1] + b[1]) / l, (a[2] + b[2]) / l];
  };
  const flat = () => -0.5;
  for (let i = 0; i < faces.length; i += 3) {
    const a = raw[faces[i]], b = raw[faces[i + 1]], c = raw[faces[i + 2]];
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    for (const tri of [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]) {
      const s = tri.map(shape);
      pushTri(out, s[0], s[1], s[2], [0.9, 0.9, 0.9], flat);
    }
  }
  return out;
}
function bakeBoulders(list, ground, minSize = 0) {
  const protos = [boulderSoup(0), boulderSoup(1)];
  const out = { pos: [], nrm: [], dat: [] };
  for (const b of list) {
    if (Math.max(b.sx, b.sz) < minSize) continue;
    const proto = protos[b.variant], c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    for (let i = 0; i < proto.pos.length; i += 3) {
      const x = proto.pos[i] * b.sx, y = proto.pos[i + 1] * b.sy, z = proto.pos[i + 2] * b.sz;
      const nx = proto.nrm[i] / b.sx, ny = proto.nrm[i + 1] / b.sy, nz = proto.nrm[i + 2] / b.sz;
      const l = Math.hypot(nx, ny, nz) || 1;
      const wx = b.x + x * c - z * s, wy = b.y + y, wz = b.z + x * s + z * c;
      out.pos.push(wx, wy, wz);
      out.nrm.push((nx * c - nz * s) / l, ny / l, (nx * s + nz * c) / l);
      out.dat.push(0.92, wy - ground(wx, wz));
    }
  }
  return out;
}
function mergeSoups(a, b) {
  return { pos: a.pos.concat(b.pos), nrm: a.nrm.concat(b.nrm), dat: a.dat.concat(b.dat) };
}
export {
  archSpan,
  bakeBoulders,
  boulderSoup,
  buildFormation,
  driftHeight,
  loft,
  lowest,
  makeStrata,
  mergeSoups,
  noise3,
  rngFrom
};

// ---------------------------------------------------------------------------
// three.js integration. One draw call per patch (formation + boulders merged).
// ---------------------------------------------------------------------------
export function createRockMaterial({ drift = 0.6, seed = 0, sandColor = 0xc48248 } = {}) {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, metalness: 0, flatShading: false });
  const uniforms = { uRockDrift: { value: drift }, uRockSeed: { value: (seed % 97) * 0.37 }, uRockSand: { value: new THREE.Color(sandColor) } };
  material.userData.rockUniforms = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 rockData;\nvarying vec2 vRockData;\nvarying vec3 vRockW;\nvarying vec3 vRockN;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRockData = rockData;\nvRockW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvRockN = normalize(mat3(modelMatrix) * objectNormal);");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
uniform float uRockDrift; uniform float uRockSeed; uniform vec3 uRockSand;
varying vec2 vRockData; varying vec3 vRockW; varying vec3 vRockN;
float rHash(vec3 p){p=fract(p*0.3183099+vec3(0.1,0.2,0.3));p*=17.0;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float rNoise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.0-2.0*f);
return mix(mix(mix(rHash(i),rHash(i+vec3(1,0,0)),f.x),mix(rHash(i+vec3(0,1,0)),rHash(i+vec3(1,1,0)),f.x),f.y),
mix(mix(rHash(i+vec3(0,0,1)),rHash(i+vec3(1,0,1)),f.x),mix(rHash(i+vec3(0,1,1)),rHash(i+vec3(1,1,1)),f.x),f.y),f.z);}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
{
  vec3 gn = normalize(vRockN);
  float y = vRockW.y + rNoise(vRockW*0.045+uRockSeed)*3.2 + rNoise(vRockW*0.19)*0.7;
  float band = rHash(vec3(floor(y/2.3),uRockSeed,1.0));
  float thin = rHash(vec3(floor(y/0.62),uRockSeed,2.0));
  vec3 c = mix(vec3(0.30,0.115,0.055), vec3(0.46,0.21,0.095), smoothstep(0.05,0.55,band));
  c = mix(c, vec3(0.60,0.37,0.19), smoothstep(0.62,0.95,band));
  c = mix(c, vec3(0.22,0.085,0.055), step(0.9,thin)*0.6);
  c *= 0.9+0.2*thin;
  c *= 1.0-0.42*smoothstep(0.55,0.85,rNoise(vec3(vRockW.x*0.42,vRockW.y*0.028,vRockW.z*0.42)+3.0))*(1.0-abs(gn.y));
  // Vertical joints belong on walls; on flat tops they read as scribbles, so fade them out there.
  c *= mix(mix(0.55,1.0,smoothstep(0.0,0.045,abs(rNoise(vec3(vRockW.x*0.9,vRockW.y*0.09,vRockW.z*0.9))-0.5))), 1.0, smoothstep(0.45,0.85,abs(gn.y)));
  // Wind-scoured sandstone grain & shallow erosion ripples on flat mesa tops.
  float topGrain = 0.78 + 0.44 * rNoise(vRockW * 0.45 + vec3(uRockSeed, 0.0, uRockSeed)) * (0.75 + 0.5 * rNoise(vRockW * 2.1));
  c *= mix(0.86 + 0.28 * rNoise(vRockW * 1.7), topGrain, smoothstep(0.55, 0.9, abs(gn.y)));
  float ledge = smoothstep(0.72,0.95,gn.y+(rNoise(vRockW*0.35)-0.5)*0.35)*(0.35+0.65*uRockDrift);
  float base = 1.0-smoothstep(0.0,0.6+uRockDrift*3.4, vRockData.y+(rNoise(vRockW*0.23)-0.5)*2.6+(rNoise(vRockW*1.3)-0.5)*0.5);
  float sand = clamp(max(ledge*0.85,base),0.0,1.0);
  float ao = vRockData.x*mix(0.55,1.0,smoothstep(-0.5,7.0,vRockData.y));
  diffuseColor.rgb *= mix(c*ao, uRockSand*(0.9+0.16*rNoise(vRockW*0.6)), sand);
}`);
  };
  material.customProgramCacheKey = () => "spice-rock-v2";
  return material;
}

function toGeometry(soup, ox, oy, oz) {
  const pos = new Float32Array(soup.pos.length);
  for (let i = 0; i < pos.length; i += 3) { pos[i] = soup.pos[i] + ox; pos[i + 1] = soup.pos[i + 1] + oy; pos[i + 2] = soup.pos[i + 2] + oz; }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(soup.nrm), 3));
  geometry.setAttribute("rockData", new THREE.BufferAttribute(new Float32Array(soup.dat), 2));
  geometry.computeBoundingSphere();
  return geometry;
}

/** Suggested archetype for a world.js rock patch. The start patch keeps its centre open for spawn and bank. */
export function archetypeFor(patch, index) {
  if (index === 0) return "arch";
  if (patch.radius < 20) return (patch.seed & 1) ? "spires" : "arch";
  return ["outcrop", "spires", "mesa"][patch.seed % 3];
}

/**
 * Build one patch in world space.
 * groundHeight(x, z) must be the game's existing terrain height (GameWorld.groundHeight).
 * Deterministic from patch.seed, so every multiplayer client gets the same collision.
 */
export function buildRockPatch(patch, { groundHeight, archetype = "outcrop", radius = patch.radius, facing = patch.approachAngle, heightScale = 1, erosion = 0.6, drift = 0.6, material, shadows = true }) {
  const baseY = groundHeight(patch.x, patch.z);
  const ground = (x, z) => groundHeight(patch.x + x, patch.z + z) - baseY;
  const f = buildFormation(archetype, { seed: patch.seed, radius, heightScale, erosion, drift, facing }, ground);
  const visual = toGeometry(mergeSoups(f.solid, bakeBoulders(f.boulders, ground)), patch.x, baseY, patch.z);
  const mesh = new THREE.Mesh(visual, material ?? createRockMaterial({ drift, seed: patch.seed }));
  mesh.name = `Rock-${archetype}`;
  mesh.castShadow = shadows;
  mesh.receiveShadow = shadows;
  // Position-only, pebbles dropped: merge these across patches, then build one MeshBVH.
  const collisionGeometry = toGeometry(mergeSoups(f.solid, bakeBoulders(f.boulders, ground, 1.2)), patch.x, baseY, patch.z);
  collisionGeometry.deleteAttribute("normal");
  collisionGeometry.deleteAttribute("rockData");
  return {
    mesh,
    collisionGeometry,
    /** Extra sand height to add to the terrain mesh around the footings (visual only). */
    driftHeight: (x, z) => driftHeight(f.footings, drift, x - patch.x, z - patch.z),
    maxHeight: f.maxHeight,
  };
}

const supportRay = new THREE.Ray();
const supportNormal = new THREE.Vector3();
/** Walkable height under the feet from the collision MeshBVH (ramps, ledges, mesa benches). */
export function rockSupportHeight(bvh, x, z, feetY, stepUp = 0.9) {
  supportRay.origin.set(x, feetY + stepUp, z);
  supportRay.direction.set(0, -1, 0);
  const hit = bvh.raycastFirst(supportRay, THREE.DoubleSide);
  if (!hit) return -Infinity;
  supportNormal.copy(hit.face.normal);
  return Math.abs(supportNormal.y) > 0.6 ? hit.point.y : -Infinity;
}
