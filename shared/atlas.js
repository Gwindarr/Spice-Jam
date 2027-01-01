// Coarse, editable geography shared by the browser and the authoritative server.
// Map samples are 250 m apart. Only the rules live here, never a full-resolution mesh.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GameAtlas = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const SIZE = 12000, CORE = 4000, STEP = 250;
  const HALF = SIZE / 2, SIDE = SIZE / STEP + 1;
  const OLD_SIDE = 8000 / STEP + 1;
  const REGIONS = [
    { name: "Inner basin", color: "#d7a55e" },
    { name: "Great Bled", color: "#cd8d56" },
    { name: "Shield Wall", color: "#926355" },
    { name: "Great Flat", color: "#f1e6c9" },
    { name: "Habbanya Erg", color: "#e2763d" },
  ];

  // Original, compressed layout inspired by Herbert's Cartographic Notes.
  // A broken mountain arc separates the lowlands from the open northern plain.
  function district(x, z) {
    if (Math.max(Math.abs(x), Math.abs(z)) <= CORE / 2) return 0;
    const scarp = -2820 + 0.000062 * x * x + 160 * Math.sin(x * 0.0023);
    if (Math.abs(z - scarp) < 360 && Math.abs(x + 250) > 180 && x < 3300) return 2;
    if (((x + 3050) / 790) ** 2 + ((z + 260) / 1350) ** 2 < 1) return 3;
    if (z > 2390 + 430 * Math.cos(x / 710) || (x > 2400 && z > -1150)) return 4;
    return 1;
  }

  function create(seed, saved = "") {
    const cells = new Uint8Array(SIDE * SIDE);
    // Both chart formats use 250 m spacing. Centre the old 8 km chart so
    // painted sites keep their world coordinates and generate the new rim.
    const width = saved.length === OLD_SIDE ** 2 ? OLD_SIDE : SIDE;
    const margin = (SIDE - width) / 2;
    const valid = saved.length === width ** 2 && /^[0-4]+$/.test(saved);
    for (let j = 0; j < SIDE; j++) {
      for (let i = 0; i < SIDE; i++) {
        const k = j * SIDE + i;
        const region = district(i * STEP - HALF, j * STEP - HALF);
        const painted = valid && i >= margin && i < SIDE - margin && j >= margin && j < SIDE - margin
          ? Number(saved[(j - margin) * width + i - margin]) : 0;
        cells[k] = region === 0 ? 0 : painted || region;
      }
    }
    return { cells, seed, phase: (seed >>> 0) % 8192, sectors: new Map() };
  }

  function paint(atlas, x, z, id, onChange) {
    if (!Number.isInteger(id) || id < 1 || id >= REGIONS.length) return;
    for (let k = 0; k < atlas.cells.length; k++) {
      // The inner race area has immutable zero-valued control points.
      if (atlas.cells[k] === 0 || atlas.cells[k] === id) continue;
      const px = (k % SIDE) * STEP - HALF;
      const pz = Math.floor(k / SIDE) * STEP - HALF;
      if ((px - x) ** 2 + (pz - z) ** 2 > (STEP * 1.48) ** 2) continue;
      atlas.cells[k] = id;
      onChange?.(px, pz);
    }
  }

  // Each sector owns a small outcrop. Its footprint fits within the sector,
  // so sampling it never depends on which neighbour was loaded first.
  function outcrop(atlas, x, z) {
    const i = Math.floor(x / STEP), j = Math.floor(z / STEP);
    const key = i * 65536 + j;
    let rock = atlas.sectors.get(key);
    if (!rock) {
      let s = atlas.seed ^ Math.imul(i, 0x9e3779b1) ^ Math.imul(j, 0x85ebca77);
      const rand = () => {
        s = (Math.imul(s ^ (s >>> 16), 0x45d9f3b) + 0x632be59b) | 0;
        return ((s ^ (s >>> 16)) >>> 0) / 4294967296;
      };
      rock = {
        x: i * STEP + 60 + 130 * rand(), z: j * STEP + 60 + 130 * rand(),
        rx: 24 + 26 * rand(), rz: 14 + 18 * rand(), height: 8 + 22 * rand(), active: rand() < 0.48,
      };
      // Bounded memoization only. Eviction never changes the resulting terrain.
      if (atlas.sectors.size >= 192) atlas.sectors.delete(atlas.sectors.keys().next().value);
      atlas.sectors.set(key, rock);
    }
    if (!rock.active) return 0;
    const dx = (x - rock.x) / rock.rx, dz = (z - rock.z) / rock.rz;
    const r2 = dx * dx + dz * dz;
    if (r2 >= 1) return 0;
    return rock.height * smooth((1 - r2) * (0.95 + 0.25 * Math.sin(x * 0.23 + z * 0.13)));
  }

  function ramp(t) {
    return Math.max(0, Math.min(1, t));
  }

  function smooth(t) {
    t = ramp(t);
    return t * t * (3 - 2 * t);
  }

  // Normalized weights use world coordinates across all mesh detail levels.
  // The shared inner race area and its approach routes keep the original dunes.
  function sample(atlas, x, z, out = {}) {
    out.bled = out.wall = out.salt = out.erg = out.knoll = out.cliff = out.stone = 0;
    const edge = Math.max(Math.abs(x), Math.abs(z)) - CORE / 2;
    if (edge <= 0) return out;
    const phase = atlas.phase;
    const u = (x + HALF + 54 * Math.sin(z / 219 + phase) + 16 * Math.sin(z / 47)) / STEP;
    const v = (z + HALF + 46 * Math.sin(x / 178 - phase) + 17 * Math.sin(x / 54)) / STEP;
    const i = Math.max(0, Math.min(SIDE - 2, Math.floor(u)));
    const j = Math.max(0, Math.min(SIDE - 2, Math.floor(v)));
    const a = smooth(u - i), b = smooth(v - j);
    const fade = smooth(edge / STEP);
    const k = i + j * SIDE;
    add(out, atlas.cells[k], (1-a) * (1-b) * fade);
    add(out, atlas.cells[k+1], a * (1-b) * fade);
    add(out, atlas.cells[k+SIDE], (1-a) * b * fade);
    add(out, atlas.cells[k+SIDE+1], a * b * fade);
    const rocky = out.bled + out.wall;
    if (rocky > 0) out.knoll = rocky * outcrop(atlas, x, z);
    // Exposed bedrock starts at the foot of the first scarp, below the rim.
    out.cliff = smooth((out.wall - 0.12) / 0.14);
    out.stone = Math.max(out.cliff, smooth(out.knoll / 6));
    return out;
  }

  function add(out, id, amount) {
    if (id === 1) out.bled += amount;
    if (id === 2) out.wall += amount;
    if (id === 3) out.salt += amount;
    if (id === 4) out.erg += amount;
  }

  function dominant(s) {
    const weights = [1 - s.bled - s.wall - s.salt - s.erg, s.bled, s.wall, s.salt, s.erg];
    return weights.indexOf(Math.max(...weights));
  }

  function isRock(s) {
    return s.stone >= 0.54 || s.salt >= 0.65;
  }

  // Interpolate random heights on triangles. Adjacent facets meet along
  // sharp, continuous edges, including across negative tile coordinates.
  function corner(i, j) {
    let n = Math.imul(i, 0x9e3779b1) ^ Math.imul(j, 0x85ebca77);
    n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    return (n ^ (n >>> 16)) / 2147483648;
  }

  function facet(u, v) {
    const i = Math.floor(u), j = Math.floor(v);
    const a = u - i, b = v - j;
    const left = corner(i, j + 1), right = corner(i + 1, j);
    if (a + b < 1) return (1 - a - b) * corner(i, j) + a * right + b * left;
    return (a + b - 1) * corner(i + 1, j + 1) + (1 - a) * left + (1 - b) * right;
  }

  function escarpment({ wall, cliff }, phases, x, z) {
    // The chart controls distance into the range. Displace the cliff lines
    // in plan so buttresses and gullies cut through several beds at once.
    const u = x + phases[3] * 211, v = z + phases[6] * 223;
    const block = facet((u + 0.36 * v) / 94, (v - 0.36 * u) / 91);
    const joint = facet((u - 0.45 * v) / 32, (v + 0.45 * u) / 53);
    const chips = facet((u + v) / 13, (v - u) / 19);
    const split = 1 - smooth(Math.abs(joint + 0.09 * chips) / 0.38);
    const cut = 0.15 * block + 0.044 * joint + 0.010 * chips - 0.026 * split;
    // Start the first ledge inside the exposed rock. Even a projecting
    // buttress must not put a steep face on the sandy floor of the pass.
    const depth = wall + smooth((wall - 0.18) / 0.20) * cut;

    // A sloping apron, two resistant cliff bands and an eroded cap.
    // Keep the centre of a gap low and let the ledges run out independently.
    const lower = ramp((depth - 0.245 + 0.034 * joint) / 0.133);
    const upper = ramp((depth - 0.455 + 0.065 * block) / 0.185);
    const cap = ramp((depth - 0.765 + 0.052 * joint) / 0.14);
    const crown = ramp((depth + 0.18 * block - 0.94) / 0.16);
    // Broken ledges and rubble taper into the sand at the foot of the wall.
    const rubble = facet((u - 0.3 * v) / 5, (v + 0.3 * u) / 6);
    return 16 * wall + 19 * smooth(wall / 0.38)
      + 61 * lower + 99 * upper + 56 * cap + 49 * crown
      + wall * (29 * block + 9 * joint - 12 * split)
      + cliff * (5 * chips + 1.8 * rubble + 6 * ramp((joint + 0.32 * chips) / 0.46));
  }

  function height(s, phases, x, z, duneField) {
    const original = 1 - s.bled - s.wall - s.salt - s.erg;
    let h = original > 0 ? original * duneField(phases, x, z) : 0;
    if (s.erg > 0) {
      h += s.erg * (2.15 * duneField(phases, x / 2.28, z / 2.28) + 2.8 * Math.sin(z / 91 + phases[4]));
    }
    if (s.bled + s.wall + s.salt > 0) {
      const sweep = Math.sin(x / 193 + phases[2]) + Math.sin(z / 149 + x / 244);
      const wash = Math.sin(x / 26 + 1.3 * Math.sin(z / 65) + phases[5]);
      h += s.bled * (14 + 3.4 * sweep + 0.9 * wash);
      h += s.salt * (7 + 0.35 * sweep + 0.08 * wash);
      if (s.wall > 0) h += escarpment(s, phases, x, z);
    }
    return h + s.knoll;
  }

  return { SIZE, CORE, STEP, SIDE, REGIONS, create, paint, sample, dominant, isRock, height };
});
