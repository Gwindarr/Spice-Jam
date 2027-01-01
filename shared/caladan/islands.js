// Build the indexed shoreline once per world. The renderer continues the
// same seeded streams when scattering boulders and trees over these profiles.
import { MathUtils } from "three";
import { buildCoasts } from "./routes.js";
import { buildOuterCoast, shelteredRadius } from "./coast.js";
import { buildHideoutCoast, coveLayout } from "./cove.js";
import { harbourLayout } from "./harbour.js";

const { sin, cos, hypot, PI } = Math;
const { smoothstep } = MathUtils;
const TAU = PI * 2;
export const archZ = -86;
export const ruins = { x: 0, z: 244, y: -25 };

export function buildGeography({ mulberry32, CALADAN }) {
  const rand = mulberry32(0x5eacca);
  const distant = mulberry32(0xc0a57);
  const islands = [];
  const keep = island(CALADAN.keep.x, CALADAN.keep.z, 150, 124, CALADAN.keep.h);
  const falls = island(184, -55, 94, 90, 127);
  island(-119, -205, 51, 66, 51);
  island(252, -234, 93, 104, 63);
  island(-293, 113, 131, 96, 63);
  island(322, 244, 141, 85, 47);
  island(34, 548, 205, 110, 121);
  island(-423, -413, 145, 184, 218);
  island(-267, -663, 159, 108, 166);
  island(611, -360, 189, 249, 228);
  island(-695, 33, 169, 346, 251);
  for (const [x, z, w, h] of [
    [-67, -85, 26, 56],
    [67, -86, 28, 55],
    [-96, 31, 20, 28],
    [134, 82, 19, 35],
    [118, 85, 8, 17],
    [-142, 118, 20, 19],
    [145, 202, 28, 43],
    [-33, -264, 18, 49],
    [-59, -299, 35, 19],
    [109, -343, 36, 74],
    [-368, 264, 48, 75],
  ]) {
    island(x, z, w, w * 1.1, h);
  }
  for (let i = 0; i < 21; i++) {
    const a = (i * TAU) / 21,
      r = 1040 + rand() * 360;
    if (cos(a) < -0.91) continue;
    island(r * sin(a), r * cos(a), 185 + rand() * 225, 161 + rand() * 168, 105 + rand() * 245);
  }
  // The old horizon is now a belt of navigable straits. A second belt
  // breaks up the open ocean, leaving a northern and eastern trade route.
  const outer = mulberry32(7917);
  for (let i = 0; i < 42; i++) {
    const a = ((i + outer() * 0.35) * TAU) / 42;
    const r = 1740 + outer() * 610;
    island(r * sin(a), r * cos(a), 65 + outer() * 135, 75 + outer() * 155, 65 + outer() * 240);
  }
  buildCoasts(island, mulberry32(0x5a11));
  buildOuterCoast(island, mulberry32);
  buildHideoutCoast(island);

  // The water depth map, projectiles and flight probes sample this often.
  // Index the complete irregular shoreline, including the submerged shelf.
  const cells = new Map();
  const cell = (x) => Math.floor(x / 256);
  const key = (i, j) => i * 128 + j;
  for (const i of islands) {
    for (let u = cell(i.x - 1.7 * i.w); u <= cell(i.x + 1.7 * i.w); u++) {
      for (let v = cell(i.z - 1.7 * i.d); v <= cell(i.z + 1.7 * i.d); v++) {
        const id = key(u, v);
        if (!cells.has(id)) cells.set(id, []);
        cells.get(id).push(i);
      }
    }
  }
  function island(x, z, w, d, h) {
    const phase = (hypot(x, z) > shelteredRadius ? distant() : rand()) * TAU;
    const data = { x, z, w, d, h, phase };
    islands.push(data);
    return data;
  }
  function profile(i, x, z) {
    const u = (x - i.x) / i.w,
      v = (z - i.z) / i.d;
    const t = Math.atan2(v, u) + i.phase;
    const r = hypot(u, v) * (1 + 0.085 * sin(4 * t) + 0.057 * cos(7 * t) + 0.032 * sin(13 * t) + 0.018 * cos(25 * t));
    const cliff = 1 - smoothstep(r, 0.67, 1.02);
    const summit = 0.77 + 0.23 * (1 - smoothstep(r, 0.12, 0.74));
    const crag = (sin(11 * u + 3 * v) + sin(17 * v - 8 * u) * 0.57 + cos(27 * v + 13 * u) * 0.43) * 0.062;
    const ridge = i.h * (cliff * summit + crag * smoothstep(r, 0.13, 0.52) * smoothstep(cliff, 0, 0.3));
    return ridge - 34 * smoothstep(r, 0.91, 1.36);
  }
  function seabed(x, z) {
    const basin = -34 + 2.3 * cos(x * 0.065 + sin(z * 0.28)) + 2.6 * sin(z * 0.04 + x * 0.056);
    return MathUtils.lerp(ruins.y, basin, smoothstep(hypot(x - ruins.x, z - ruins.z), 22, 54));
  }
  function land(x, z) {
    let y = seabed(x, z);
    const local = cells.get(key(cell(x), cell(z)));
    if (!local) return y;
    for (const i of local) {
      if (Math.abs(i.x - x) > 1.7 * i.w || Math.abs(i.z - z) > 1.7 * i.d) continue;
      y = Math.max(y, profile(i, x, z));
    }
    return y;
  }
  const harbour = harbourLayout(keep, CALADAN);
  const cove = coveLayout();
  const archRange = (x) => Math.sqrt(Math.max(0, 1 - (x / 55) ** 2)) * 65;
  function ground(x, z, y) {
    let height = land(x, z);
    if (Math.abs(z - archZ) < 20 && Math.abs(x) < 65 && y > archRange(x) - 3) {
      height = Math.max(height, 90 * Math.sqrt(1 - (x / 65) ** 2));
    }
    return Math.max(height, harbour.ground(x, z, y), cove.ground(x, z));
  }
  function roof(x, z) {
    if (Math.abs(z - archZ) > 21 || Math.abs(x) > 56) return Infinity;
    return archRange(x) - 5;
  }
  return { islands, keep, falls, rand, distant, profile, seabed, land, harbour, cove, ground, roof };
}
