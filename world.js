// Shared deterministic terrain and spice placement. No rendering or client state.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GameWorld = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  // One place for the map's size and layout; the server and the page both read it.
  const CONFIG = {
    worldSize: 4000,
    // Each team spawns and banks at its own base, about 2,000 units apart.
    bases: { fremen: { x: -700, z: -700 }, harkonnen: { x: 700, z: 700 } },
    playerStart: { x: -700, z: -700 },
    spiceNodeCount: 24,
    landmarkCount: 8,
    outpostCount: 34,
  };
  // Each team's base mesa has three craft parked on the sand: the classic Raptor Scout,
  // the newer-model 4-wing Dragonfly Thopter, and an orbital-capable Guild Lighter shuttle.
  const RAPTOR_PADS = [
    { id: "fremen", model: "raptor", x: CONFIG.bases.fremen.x - 2, z: CONFIG.bases.fremen.z + 52, yaw: Math.PI },
    { id: "fremen-dragonfly", model: "dragonfly", x: CONFIG.bases.fremen.x + 28, z: CONFIG.bases.fremen.z + 48, yaw: Math.PI },
    { id: "fremen-lighter", model: "lighter", x: CONFIG.bases.fremen.x - 36, z: CONFIG.bases.fremen.z + 56, yaw: Math.PI },
    { id: "harkonnen", model: "raptor", x: CONFIG.bases.harkonnen.x + 2, z: CONFIG.bases.harkonnen.z - 52, yaw: 0 },
    { id: "harkonnen-dragonfly", model: "dragonfly", x: CONFIG.bases.harkonnen.x - 28, z: CONFIG.bases.harkonnen.z - 48, yaw: 0 },
    { id: "harkonnen-lighter", model: "lighter", x: CONFIG.bases.harkonnen.x + 36, z: CONFIG.bases.harkonnen.z - 56, yaw: 0 },
  ];
  // Colossal Spacing Guild Heighliner anchored in low Arrakis orbit.
  const HEIGHLINER = {
    x: 0,
    y: 1450,
    z: -320,
    length: 440,
    outerRadius: 68,
    innerRadius: 54,
    deckY: 1416,
    deckHalfWidth: 38,
    deckHalfLength: 192,
    sanctumY: 1420,
    sanctumHalfWidth: 20,
    sanctumMinZ: -512,
    sanctumMaxZ: -445,
    rampMaxZ: -425,
    navigatorPos: { x: 0, y: 1420, z: -486 },
    orbitalCeiling: 2400,
  };
  // Height of the Heighliner's magnetic landing deck / Navigator sanctum ramp at (x, z), or -Infinity.
  function heighlinerDeckHeight(x, z) {
    const dx = Math.abs(x - HEIGHLINER.x);
    if (dx > HEIGHLINER.deckHalfWidth) return -Infinity;
    const minZ = HEIGHLINER.z - HEIGHLINER.deckHalfLength;
    const maxZ = HEIGHLINER.z + HEIGHLINER.deckHalfLength;
    if (z < minZ || z > maxZ) return -Infinity;
    if (dx <= HEIGHLINER.sanctumHalfWidth && z >= HEIGHLINER.sanctumMinZ && z <= HEIGHLINER.rampMaxZ) {
      if (z <= HEIGHLINER.sanctumMaxZ) return HEIGHLINER.sanctumY;
      const t = (HEIGHLINER.rampMaxZ - z) / (HEIGHLINER.rampMaxZ - HEIGHLINER.sanctumMaxZ);
      return HEIGHLINER.deckY + (HEIGHLINER.sanctumY - HEIGHLINER.deckY) * t;
    }
    return HEIGHLINER.deckY;
  }
  function isOnHeighlinerDeck(x, y, z) {
    const floor = heighlinerDeckHeight(x, z);
    if (floor === -Infinity) return false;
    return y >= floor - 4 && y <= floor + 48;
  }
  function isInsideHeighliner(x, y, z) {
    const halfLen = HEIGHLINER.length * 0.5;
    if (Math.abs(z - HEIGHLINER.z) > halfLen + 4) return false;
    const r = Math.hypot(x - HEIGHLINER.x, y - HEIGHLINER.y);
    return r <= HEIGHLINER.outerRadius + 2;
  }
  // A piloted craft this far above the ground is out of the worm's reach.
  const RAPTOR_AIRBORNE_HEIGHT = 8;
  const BASE = CONFIG.playerStart;
  const BASES = [CONFIG.bases.fremen, CONFIG.bases.harkonnen];
  function mulberry32(seed) {
    return () => {
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function randomRange(min, max, rng) { return min + (max - min) * rng(); }
  function isInStartZone(x, z) { return BASES.some(b => Math.hypot(x - b.x, z - b.z) <= 12); }
  // Smooth 2D periodic value noise table for deterministic domain-warped dunes.
  function makeNoiseGrid(size, rng) {
    const table = new Float32Array(size * size);
    for (let i = 0; i < table.length; i += 1) table[i] = (rng() * 2) - 1;
    const mask = size - 1;
    return function sample(x, z) {
      const xi = Math.floor(x);
      const zi = Math.floor(z);
      const xf = x - xi;
      const zf = z - zi;
      const u = xf * xf * (3 - (2 * xf));
      const v = zf * zf * (3 - (2 * zf));
      const x0 = xi & mask;
      const x1 = (xi + 1) & mask;
      const z0 = (zi & mask) * size;
      const z1 = ((zi + 1) & mask) * size;
      const a = table[z0 + x0] + ((table[z0 + x1] - table[z0 + x0]) * u);
      const b = table[z1 + x0] + ((table[z1 + x1] - table[z1 + x0]) * u);
      return a + ((b - a) * v);
    };
  }
  // Asymmetric wind-sculpted dune profile: long windward slope (skew ~0.70) rising to a
  // razor-sharp knife-edge crest, then dropping steeply down the leeward slip-face.
  function ridgedDune(phase, skew) {
    const e = phase - Math.floor(phase);
    const n = e < skew ? e / skew : (1 - e) / (1 - skew);
    return (n * n * (3 - (2 * n)) * 0.50) + (n * 0.50);
  }
  function createTerrain(seed, rng = mulberry32(seed)) {
    // Advance the shared rng by the original 12 draws so rockPatch placement stays identical per seed.
    const legacyDraws = [];
    for (let i = 0; i < 12; i += 1) legacyDraws.push(rng());
    // Dedicated sub-RNG for the warp tables and ridged dune field.
    const warpRng = mulberry32((seed ^ 0x51a7c3) >>> 0);
    const warpCoarse = makeNoiseGrid(64, warpRng);
    const warpMed = makeNoiseGrid(64, warpRng);
    // Primary wind-aligned transverse ridges oriented to catch low raking sunlight
    // across the horizon, plus secondary cross-dunes and subtle sand swells.
    const primaryAngle = 2.58 + ((legacyDraws[0] - 0.5) * 0.24); // windward faces sun, slip-face drops into shadow
    const secondaryAngle = primaryAngle + 1.08 + ((legacyDraws[2] - 0.5) * 0.22);
    const swellAngle = primaryAngle - 0.85 + ((legacyDraws[4] - 0.5) * 0.35);
    const duneLayers = [
      { amp: 25.5, freq: 0.0048, skew: 0.74, warp: 1.15, warpScale: 0.0034, modScale: 0.0021, modMin: 0.34, modMax: 1.22,
        xf: Math.cos(primaryAngle) * 0.0048, zf: Math.sin(primaryAngle) * 0.0048, phase: legacyDraws[1] },
      { amp: 4.4,  freq: 0.0082, skew: 0.70, warp: 1.45, warpScale: 0.0062, modScale: 0.0042, modMin: 0.15, modMax: 1.0,
        xf: Math.cos(secondaryAngle) * 0.0082, zf: Math.sin(secondaryAngle) * 0.0082, phase: legacyDraws[3] },
      { amp: 1.4,  freq: 0.016,  skew: 0.55, warp: 1.2,  warpScale: 0.012,  modScale: 0.008,  modMin: 0.3,  modMax: 1.0,
        xf: Math.cos(swellAngle) * 0.016, zf: Math.sin(swellAngle) * 0.016, phase: legacyDraws[5] },
    ];
    const duneField = { layers: duneLayers, warpCoarse, warpMed };
function createRockPatches() {
	      const patches = [];
	      const halfWorld = (CONFIG.worldSize * 0.5) - 90;

	      function canPlacePatch(x, z, radius, gap = 12) {
	        if (Math.abs(x) > halfWorld || Math.abs(z) > halfWorld) return false;
	        for (const patch of patches) {
	          const dx = x - patch.x;
	          const dz = z - patch.z;
	          const minDist = patch.radius + radius + gap;
	          if ((dx * dx) + (dz * dz) < minDist * minDist) return false;
	        }
	        return true;
	      }

	      function pushPatch(x, z, radius, plateauRadius, rise, major, approachAngle, gap = 12) {
	        if (!canPlacePatch(x, z, radius, gap)) return false;
	        patches.push({
	          x,
	          z,
	          radius,
	          plateauRadius,
	          rise,
	          major,
	          approachAngle,
	          seed: Math.floor(rng() * 0x7fffffff),
	        });
	        return true;
	      }

	      // Base mesas come first so index 0 and 1 are always the two team bases.
	      for (const base of BASES) {
	        pushPatch(base.x, base.z, 39, 21, 12, true, rng() * Math.PI * 2, 0);
	      }

	      // Ring around the base: a few reachable safe spots after leaving spawn, far enough
	      // out that they never crowd the first spice patch.
	      let nearStartPlaced = 0;
	      for (let attempt = 0; attempt < 360 && nearStartPlaced < 6; attempt += 1) {
	        const ringBase = BASES[nearStartPlaced < 3 ? 0 : 1];
	        const slot = attempt % 8;
	        const angle = ((slot / 8) * Math.PI * 2) + randomRange(-0.2, 0.2, rng);
	        const dist = randomRange(190, 280, rng);
	        const x = ringBase.x + (Math.cos(angle) * dist);
	        const z = ringBase.z + (Math.sin(angle) * dist);
	        if (isInStartZone(x, z)) continue;
	        if (
	          pushPatch(
	            x,
	            z,
	            randomRange(10.5, 16.5, rng),
	            randomRange(4.2, 7.8, rng),
	            randomRange(3.4, 5.8, rng),
	            false,
	            angle + Math.PI + randomRange(-0.55, 0.55, rng),
	            16
	          )
	        ) {
	          nearStartPlaced += 1;
	        }
	      }

	      // Far landmarks: visible on the horizon and rare.
	      let landmarkPlaced = 0;
	      for (let attempt = 0; attempt < 600 && landmarkPlaced < CONFIG.landmarkCount; attempt += 1) {
	        const angle = rng() * Math.PI * 2;
	        // Square root spreads them evenly by area instead of bunching at the centre.
	        const dist = Math.sqrt(randomRange(0.04, 1, rng)) * (halfWorld - 16);
	        const x = Math.cos(angle) * dist;
	        const z = Math.sin(angle) * dist;
	        if (
	          pushPatch(
	            x,
	            z,
	            randomRange(27, 38, rng),
	            randomRange(12, 18, rng),
	            randomRange(8.4, 12.8, rng),
	            true,
	            angle + Math.PI + randomRange(-0.4, 0.4, rng),
	            18
	          )
	        ) {
	          landmarkPlaced += 1;
	        }
	      }

	      // Sparse outposts: long dangerous sand stretches between safe positions.
	      let outpostPlaced = 0;
	      for (let attempt = 0; attempt < 1600 && outpostPlaced < CONFIG.outpostCount; attempt += 1) {
	        const angle = rng() * Math.PI * 2;
	        const dist = Math.sqrt(randomRange(0.01, 1, rng)) * (halfWorld - 24);
	        const x = Math.cos(angle) * dist;
	        const z = Math.sin(angle) * dist;
	        const major = rng() < 0.16;
	        const radius = major
	          ? randomRange(18, 28, rng)
	          : randomRange(10.5, 17.5, rng);
	        const plateauRadius = major
	          ? randomRange(8, 12.5, rng)
	          : randomRange(4.2, 7.4, rng);
	        const rise = major
	          ? randomRange(6, 8.8, rng)
	          : randomRange(3.2, 5.4, rng);
	        if (
	          pushPatch(
	            x,
	            z,
	            radius,
	            plateauRadius,
	            rise,
	            major,
	            angle + Math.PI + randomRange(-0.55, 0.55, rng),
	            major ? 18 : 14
	          )
	        ) {
	          outpostPlaced += 1;
	        }
	      }

	      return patches;
	    }
    return { duneLayers, duneField, rockPatches: createRockPatches() };
  }
  function duneHeight(terrain, x, z) {
    const field = terrain.duneField;
    if (!field) {
      return terrain.duneLayers.reduce((h, l) => h + Math.max(0, Math.sin(x*l.xf + z*l.zf + l.phase))*l.amp, 0);
    }
    const { layers, warpCoarse, warpMed } = field;
    const w0 = warpCoarse(x * 0.0032, z * 0.0032);
    const w1 = warpMed((x * 0.0068) + 11.3, (z * 0.0068) - 7.1);
    const m0 = 0.5 + (0.5 * warpCoarse((x * 0.0020) + 23.7, (z * 0.0020) + 5.4));
    const m1 = 0.5 + (0.5 * warpMed((x * 0.0042) - 14.2, (z * 0.0042) + 19.8));

    const l0 = layers[0];
    const amp0 = l0.amp * (l0.modMin + ((l0.modMax - l0.modMin) * m0));
    let h = ridgedDune((x * l0.xf) + (z * l0.zf) + l0.phase + (w0 * l0.warp) + (w1 * 0.28), l0.skew) * amp0;

    const l1 = layers[1];
    const amp1 = l1.amp * (l1.modMin + ((l1.modMax - l1.modMin) * m1));
    h += ridgedDune((x * l1.xf) + (z * l1.zf) + l1.phase + (w1 * l1.warp) + (w0 * 0.55), l1.skew) * amp1;

    // Smooth organic mid-scale sand swells (no repeating cross-stripes).
    h += (warpMed((x * 0.015) + 4.7, (z * 0.015) - 13.4) + 1) * 1.1;
    // Gentle macro basin undulation so the desert rolls organically over kilometres.
    h += (warpCoarse((x * 0.0014) - 9.1, (z * 0.0014) + 31.2) + 1) * 4.5;
    return h;
  }
  // The foot of the ramp must meet the sand under the player, even on a steep dune.
  function patchHeight(p, distance, top, sand) {
    if (distance <= p.plateauRadius) return top;
    const t = (p.radius - distance) / (p.radius - p.plateauRadius);
    return sand + (top - sand) * t;
  }
  function groundHeight(terrain, x, z) {
    const sand = duneHeight(terrain, x, z);
    let h = sand;
    for (const p of terrain.rockPatches) {
      const d = Math.hypot(x-p.x,z-p.z);
      if (d > p.radius) continue;
      h = Math.max(h, patchHeight(p, d, duneHeight(terrain,p.x,p.z) + p.rise, sand));
    }
    return h;
  }
  function spicePosition(seed, id, cycle, type, nodes, terrain = createTerrain(seed)) {
    const valid = (x,z) => {
      if (terrain.rockPatches.some(p => Math.hypot(x-p.x,z-p.z) < p.radius + (type === 'plume' ? 140 : 46))) return false;
      return !nodes.some(n => n.id !== id && (n.active || n.reserved) && Number.isFinite(n.x) && Math.hypot(x-n.x,z-n.z) < 95);
    };
    // Patches 0 and 1 are the starter patches beside each base.
    if (id === 0 || id === 1) {
      const home = BASES[id];
      for (const d of [92,104,116]) for (const a of [-.16,.16,-.3,.3,-.42,.42,0]) {
        const x=home.x+Math.cos(a*Math.PI)*d, z=home.z+Math.sin(a*Math.PI)*d;
        if (valid(x,z)) return {x,z};
      }
    }
    // Search the perpendicular bisector, starting at the midpoint. Both teams
    // get the same straight-line distance and the usual rock and spice clearance.
    if (type === 'plume' && cycle === 0) {
      const [a,b] = BASES;
      const len = Math.hypot(b.x-a.x, b.z-a.z);
      for (let i=0; i<=144; i++) {
        const offset = Math.ceil(i/2) * (i%2 ? 25 : -25);
        const x = (a.x+b.x)/2 + offset*(b.z-a.z)/len;
        const z = (a.z+b.z)/2 - offset*(b.x-a.x)/len;
        if (valid(x,z)) return {x,z};
      }
    }
    const rng = mulberry32((seed ^ Math.imul(id+1,0x9e3779b9) ^ Math.imul(cycle,0x517cc1b7)) >>> 0);
    const edge = (CONFIG.worldSize * 0.5) - 70;
    for (let i=0;i<10000;i++) {
      const x=randomRange(-edge,edge,rng),z=randomRange(-edge,edge,rng);
      if (valid(x,z)) return {x,z};
    }
    throw new Error('Cannot place spice node');
  }
  function initialNodes(seed, terrain = createTerrain(seed)) {
    const nodes=[];
    for (let id=0;id<CONFIG.spiceNodeCount;id++) {
      const type=id===CONFIG.spiceNodeCount-1?'plume':'small';
      nodes.push({id,type,active:true,...spicePosition(seed,id,0,type,nodes,terrain)});
    }
    return nodes;
  }
  return {CONFIG, RAPTOR_PADS, RAPTOR_AIRBORNE_HEIGHT, HEIGHLINER, heighlinerDeckHeight, isOnHeighlinerDeck, isInsideHeighliner, mulberry32, createTerrain, duneHeight, patchHeight, groundHeight, spicePosition, initialNodes};
});
