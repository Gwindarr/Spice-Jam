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
  // One Raptor Scout ornithopter waits on the sand beside each team's base mesa: the craft is
  // too big for the mesa top.
  const RAPTOR_PADS = [
    { id: "fremen", x: CONFIG.bases.fremen.x - 2, z: CONFIG.bases.fremen.z + 52, yaw: Math.PI },
    { id: "harkonnen", x: CONFIG.bases.harkonnen.x + 2, z: CONFIG.bases.harkonnen.z - 52, yaw: 0 },
  ];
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
  function createTerrain(seed, rng = mulberry32(seed)) {
    const duneLayers = [[30,.016],[26,.010],[20,.013],[9,.038],[7,.042],[1.8,.13]].map(([amp, mag]) => {
      const angle = rng() * Math.PI * 2;
      return {amp, xf: Math.cos(angle)*mag, zf: Math.sin(angle)*mag, phase: rng()*Math.PI*2};
    });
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
    return { duneLayers, rockPatches: createRockPatches() };
  }
  function duneHeight(terrain, x, z) {
    return terrain.duneLayers.reduce((h, l) => h + Math.max(0, Math.sin(x*l.xf + z*l.zf + l.phase))*l.amp, 0);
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
  return {CONFIG, RAPTOR_PADS, RAPTOR_AIRBORNE_HEIGHT, mulberry32, createTerrain, duneHeight, patchHeight, groundHeight, spicePosition, initialNodes};
});
