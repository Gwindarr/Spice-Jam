// Shared deterministic terrain and spice placement. No rendering or client state.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./atlas.js"));
  else root.GameWorld = factory(root.GameAtlas);
})(typeof globalThis !== "undefined" ? globalThis : this, function (Atlas) {
  "use strict";
  // One place for the map's size and layout; the server and the page both read it.
  const CONFIG = {
    worldSize: Atlas.SIZE,
    walkLimit: Atlas.SIZE / 2 - 10,
    raceSize: Atlas.CORE,
    // Each team spawns and banks at its own base, about 2,000 units apart.
    bases: { fremen: { x: -700, z: -700 }, harkonnen: { x: 700, z: 700 } },
    playerStart: { x: -700, z: -700 },
    spiceNodeCount: 44,
    frontierStart: 23,
    outerStart: 31,
    landmarkCount: 8,
    outpostCount: 34,
    // The field coordinates are relative to Arrakeen's centre.
    arrakeen: { x: 1290, z: -2190, halfX: 430, halfZ: 165, y: 24, blend: 58,
      field: { x: 296, z: -28, radius: 88, height: 4 } },
  };
  // Both teams have a Raptor, the two Dragonflies and a Guild Lighter.
  const RAPTOR_PADS = [
    { id: "fremen", model: "raptor", x: CONFIG.bases.fremen.x - 2, z: CONFIG.bases.fremen.z + 52, yaw: Math.PI },
    { id: "fremen-dragonfly", model: "dragonfly", x: CONFIG.bases.fremen.x + 28, z: CONFIG.bases.fremen.z + 48, yaw: Math.PI },
    { id: "fremen-lighter", model: "lighter", x: CONFIG.bases.fremen.x - 36, z: CONFIG.bases.fremen.z + 56, yaw: Math.PI },
    { id: "harkonnen", model: "raptor", x: CONFIG.bases.harkonnen.x + 2, z: CONFIG.bases.harkonnen.z - 52, yaw: 0 },
    { id: "harkonnen-dragonfly", model: "dragonfly", x: CONFIG.bases.harkonnen.x - 28, z: CONFIG.bases.harkonnen.z - 48, yaw: 0 },
    { id: "harkonnen-lighter", model: "lighter", x: CONFIG.bases.harkonnen.x + 36, z: CONFIG.bases.harkonnen.z - 56, yaw: 0 },
    { id: "fremen-dragonfly-solo", model: "dragonfly-solo", x: CONFIG.bases.fremen.x + 58, z: CONFIG.bases.fremen.z + 44, yaw: Math.PI },
    { id: "harkonnen-dragonfly-solo", model: "dragonfly-solo", x: CONFIG.bases.harkonnen.x - 58, z: CONFIG.bases.harkonnen.z - 44, yaw: 0 },
  ];
  function aircraftPads(terrain) {
    const city = terrain.city;
    if (!city) return RAPTOR_PADS;
    const field = city.field;
    return [...RAPTOR_PADS, { id: "arrakeen", model: "raptor",
      x: city.x + field.x - 34, z: city.z + field.z + 42, yaw: Math.PI / 2 }];
  }
  // Fixed equipment shared by solo play and the server. A rack can be empty after a drop.
  function craftWeapons(model) {
    return { armed: model === "raptor" || model === "dragonfly" || model === "dragonfly-solo", thumperRack: model === "raptor" };
  }
  // Guild Heighliner anchored in low Arrakis orbit: a closed hull three kilometres long.
  // The cargo hold sits amidships; the only way in is the bay tunnel through the port flank.
  const HEIGHLINER = {
    x: 0,
    y: 1450,
    z: -320,
    length: 3000,
    halfWidth: 300,
    top: 1880,           // the flat roof
    bottom: 1360,
    roofHalfWidth: 180,  // the roof is flat this far either side of the centreline...
    roofAft: -1150,      // ...and between these distances along the hull from its middle
    roofFore: 1000,
    deckY: 1416,
    deckHalfWidth: 110,
    deckHalfLength: 420,
    holdHeight: 150,
    bay: { side: -1, z: 120, halfWidth: 50, height: 46 }, // z is along the hull from its middle
    sanctumY: 1420,
    sanctumHalfWidth: 30,
    sanctumMinZ: -740,
    sanctumMaxZ: -650,
    rampMaxZ: -630,
    navigatorPos: { x: 0, y: 1420, z: -700 },
    orbitalCeiling: 2400,
  };
  // The two worlds share a coordinate system. Caladan's Heighliner is rotated
  // a quarter turn so its tunnel faces the Lighter pad at the harbour.
  const CALADAN = {
    // Sea level covers the shallows. The waterline is the height of a swimmer's boots.
    x: 24576, z: 0, radius: 9200, seaLevel: 0, waterline: -3.1,
    keep: { x: -225, z: -194, h: 47 }, apron: 161, berth: 23,
  };
  const CALADAN_SHIP = {
    yaw: Math.PI / 2,
    x: CALADAN.x + CALADAN.keep.x + CALADAN.berth - HEIGHLINER.bay.z,
    z: CALADAN.z + CALADAN.keep.z + CALADAN.apron - 310 - HEIGHLINER.halfWidth,
  };
  function onCaladan(x, z) {
    return Math.abs(x - CALADAN.x) < CALADAN.radius + 400 &&
      Math.hypot(x - CALADAN.x, z - CALADAN.z) < CALADAN.radius + 400;
  }
  function inArrakisShipFrame(x, z) {
    return [HEIGHLINER.x + CALADAN_SHIP.z - z, HEIGHLINER.z + x - CALADAN_SHIP.x];
  }
  // Height of the hold's deck, the bay tunnel's floor or the sanctum ramp at (x, z), or -Infinity.
  function heighlinerDeckHeight(x, z) {
    if (onCaladan(x, z)) [x, z] = inArrakisShipFrame(x, z);
    const dx = x - HEIGHLINER.x, dz = z - HEIGHLINER.z, bay = HEIGHLINER.bay;
    const inHold = Math.abs(dx) <= HEIGHLINER.deckHalfWidth && Math.abs(dz) <= HEIGHLINER.deckHalfLength;
    const along = dx * bay.side;
    const inTunnel = along >= HEIGHLINER.deckHalfWidth && along <= HEIGHLINER.halfWidth && Math.abs(dz - bay.z) <= bay.halfWidth;
    if (!inHold && !inTunnel) return -Infinity;
    if (inHold && Math.abs(dx) <= HEIGHLINER.sanctumHalfWidth && z >= HEIGHLINER.sanctumMinZ && z <= HEIGHLINER.rampMaxZ) {
      if (z <= HEIGHLINER.sanctumMaxZ) return HEIGHLINER.sanctumY;
      const t = (HEIGHLINER.rampMaxZ - z) / (HEIGHLINER.rampMaxZ - HEIGHLINER.sanctumMaxZ);
      return HEIGHLINER.deckY + (HEIGHLINER.sanctumY - HEIGHLINER.deckY) * t;
    }
    return HEIGHLINER.deckY;
  }
  // The Heighliner surface someone at height y stands on: the deck inside, or the flat roof outside.
  function heighlinerFloor(x, y, z) {
    if (onCaladan(x, z)) [x, z] = inArrakisShipFrame(x, z);
    const deck = heighlinerDeckHeight(x, z);
    if (deck > -Infinity && y >= deck - 4 && y <= deck + 48) return deck;
    const dz = z - HEIGHLINER.z;
    const onRoof = Math.abs(x - HEIGHLINER.x) <= HEIGHLINER.roofHalfWidth && dz >= HEIGHLINER.roofAft && dz <= HEIGHLINER.roofFore;
    return onRoof && y >= HEIGHLINER.top - 4 && y <= HEIGHLINER.top + 80 ? HEIGHLINER.top : -Infinity;
  }
  function isOnHeighlinerDeck(x, y, z) {
    return heighlinerFloor(x, y, z) > -Infinity;
  }
  function isInsideHeighliner(x, y, z) {
    if (onCaladan(x, z)) [x, z] = inArrakisShipFrame(x, z);
    return Math.abs(x - HEIGHLINER.x) <= HEIGHLINER.halfWidth + 2 && Math.abs(z - HEIGHLINER.z) <= HEIGHLINER.length / 2 + 4
      && y >= HEIGHLINER.bottom - 2 && y <= HEIGHLINER.top + 80;
  }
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
  const BASE_PLATEAU_RADIUS = 21;
  function isOnBasePlatform(x, z) {
    return BASES.some(b => Math.hypot(x - b.x, z - b.z) <= BASE_PLATEAU_RADIUS);
  }
  function isInStartZone(x, z) { return BASES.some(b => Math.hypot(x - b.x, z - b.z) <= 12); }
  function createTerrain(seed, rng = mulberry32(seed), chart = "") {
    // Keep the same twelve random draws before placing rocks and spice.
    const phases = Array.from({ length: 12 }, () => rng() * Math.PI * 2);
function createRockPatches() {
	      const patches = [];
	      const halfWorld = (CONFIG.raceSize * 0.5) - 90;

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
	        pushPatch(base.x, base.z, 39, BASE_PLATEAU_RADIUS, 12, true, rng() * Math.PI * 2, 0);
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

	      nameFormations(patches);
	      return patches;
	    }

    // The big landmark patches each carry a sandstone formation. Which one, how large and
    // which way it faces is decided here, from the patch's own seed, so the server knows as
    // well as the page which of them break the wind. No two neighbours in the list match.
    const FORMATIONS = ["wall", "horseshoe", "arch", "mesa", "pinnacle", "outcrop", "stacks"];
    const FORMATION_SHELTER = new Set(["wall", "horseshoe", "mesa", "outcrop"]);
    const WIND_ANGLE = Math.atan2(0.39, 0.92); // the prevailing wind, as in storm.js
    function nameFormations(patches) {
      // The first landmark is always full-size spires (the climbing checks are measured on
      // it); the rest take the other shapes in turn, starting from a different one on each map.
      const turn = patches[0].seed % FORMATIONS.length;
      const order = ["spires", ...FORMATIONS.slice(turn), ...FORMATIONS.slice(0, turn)];
      let count = 0;
      for (let i = 2; i < patches.length; i += 1) {
        const patch = patches[i];
        if (!patch.major || patch.radius < 26) continue;
        const r = mulberry32(patch.seed ^ 0x51ed27);
        const kind = order[count % order.length], first = count === 0;
        count += 1;
        // Broad ones fill their patch, and take a bigger patch where there is room for it;
        // needles and stacks stand small in theirs.
        const broad = kind === "wall" || kind === "horseshoe" || kind === "mesa";
        if (broad) {
          const wanted = patch.radius * randomRange(1.2, 1.6, r), edge = CONFIG.raceSize * 0.5 - 90 - wanted;
          const room = Math.abs(patch.x) < edge && Math.abs(patch.z) < edge
            && patches.every(o => o === patch || Math.hypot(o.x - patch.x, o.z - patch.z) > o.radius + wanted + 18);
          if (room) patch.radius = wanted;
        }
        const scale = broad ? randomRange(0.85, 1, r)
          : kind === "pinnacle" || kind === "stacks" ? randomRange(0.4, 0.65, r) : first ? 1 : randomRange(0.55, 1, r);
        patch.formation = {
          kind,
          radius: patch.radius * scale,
          height: broad ? randomRange(0.65, 1.05, r) : first ? 1 : randomRange(0.75, 1.45, r),
          // A wall lies across the wind and a horseshoe opens downwind, so both have a lee.
          facing: kind === "wall" ? WIND_ANGLE + Math.PI / 2 + randomRange(-0.3, 0.3, r)
            : kind === "horseshoe" ? WIND_ANGLE + randomRange(-0.3, 0.3, r) : patch.approachAngle,
          shelter: FORMATION_SHELTER.has(kind),
        };
      }
    }
    const baseSand = BASES.map(b => duneField(phases, b.x, b.z));
    return { atlas: Atlas.create(seed, chart), phases, baseSand, rockPatches: createRockPatches() };
  }
  // A long windward ramp folds into a shorter slip face. Both sides ease out
  // at the foot, but the change of slope at the crest stays sharp.
  function ridge(cycles) {
    const t = cycles - Math.floor(cycles);
    const r = Math.min(t / 0.71, (1 - t) / 0.29);
    return r * r * (2 - r);
  }

  const region = {};
  // How much of the ground here belongs to the city's levelled rock: 1 inside, 0 past the blend.
  function cityWeight(terrain, x, z) {
    const c = terrain.city;
    if (!c) return 0;
    const dx = Math.max(0, Math.abs(x - c.x) - c.halfX), dz = Math.max(0, Math.abs(z - c.z) - c.halfZ);
    const t = 1 - Math.hypot(dx, dz) / c.blend;
    return t <= 0 ? 0 : t * t * (3 - 2 * t);
  }
  function duneHeight(terrain, x, z, surface = region) {
    const height = wildHeight(terrain, x, z, surface);
    const w = surface.city = cityWeight(terrain, x, z);
    // Only the solo operation supplies these footprints. Keep the exterior
    // continuous with the surrounding dunes, even on a hand-painted chart.
    if (terrain.sites) for (const site of terrain.sites) {
      const edge = site.radius + 48;
      if (Math.abs(x - site.x) >= edge || Math.abs(z - site.z) >= edge) continue;
      const t = Math.min(1, (edge - Math.hypot(x - site.x, z - site.z)) / 48);
      if (t <= 0) continue;
      const blend = t * t * (3 - 2 * t);
      surface.stone += ((site.sand ? 0 : 1) - surface.stone) * blend;
      surface.cliff *= 1 - blend;
      return height + (site.y - height) * blend;
    }
    if (w === 0) return height;
    surface.stone = Math.max(surface.stone, w * 0.72);
    surface.cliff *= 1 - w;
    return height + (terrain.city.y - height) * w;
  }
  function wildHeight(terrain, x, z, surface) {
    Atlas.sample(terrain.atlas, x, z, surface);
    if (Math.max(Math.abs(x), Math.abs(z)) > CONFIG.raceSize / 2) {
      return Atlas.height(surface, terrain.phases, x, z, duneField);
    }
    const height = duneField(terrain.phases, x, z);
    // Keep both mesa tops clear on every seed. Ease the slope back in
    // across the approach, without a hard transition at the ramp.
    for (let i = 0; i < BASES.length; i++) {
      const dx = x - BASES[i].x;
      const dz = z - BASES[i].z;
      const distance2 = dx * dx + dz * dz;
      if (distance2 >= 120 * 120) continue;
      const t = Math.sqrt(distance2) / 120;
      const weight = 0.38 + 0.62 * t * t * (3 - 2 * t);
      return terrain.baseSand[i] + weight * (height - terrain.baseSand[i]);
    }
    return height;
  }

  function duneField(p, x, z) {
    // Coordinates along and across the prevailing wind. Bend the crest line
    // more than the foot, so the ends of the dunes curl out into the flats.
    const u = 0.92 * x + 0.39 * z;
    const v = 0.92 * z - 0.39 * x;
    const basin = Math.sin(u * 0.006 + v * 0.004 + p[0]) * 7
      + Math.sin(v * 0.009 - u * 0.003 + p[1]) * 5;
    const sweep = Math.sin(v * 0.016 + u * 0.004 + p[2]);
    const hook = Math.sin(v * 0.033 - u * 0.007 + p[3] + sweep);
    const bend = sweep * 34 + hook * 8 + Math.sin(v * 0.059 + u * 0.009 + p[4]) * 2.2;
    const drift = Math.sin(u * 0.009 + v * 0.012 + p[5]);
    const primary = ridge((u + bend + drift * 14) / 264 + p[6]);
    const high = primary * (29 + 6 * sweep + 4 * Math.sin(v * 0.025 - u * 0.012 + p[7]));
    // Smaller, oblique ridges die away underneath the main dune.
    const spur = u - v * 0.34 + bend * 0.45 + Math.sin(v * 0.045 + u * 0.016 + p[8]) * 8;
    const secondary = ridge(spur / 101 + p[9]) * (10 + 4 * drift);
    const ripples = ridge((u + v * 0.22 + hook * 4 + Math.sin(v * 0.1 + p[10]) * 1.4) / 37 + p[11]);
    const low = secondary + ripples * 1.8;
    // Smooth maximum over a five-unit band where the two systems meet.
    const overlap = Math.max(0, 5 - Math.abs(high - low));
    return 14 + basin + Math.max(high, low) + overlap * overlap / 20;
  }
  function isBedrock(terrain, x, z) {
    if (terrain.sites) for (const site of terrain.sites) {
      if ((x - site.x) ** 2 + (z - site.z) ** 2 <= (site.radius + 10) ** 2) return !site.sand;
    }
    if (cityWeight(terrain, x, z) >= 0.75) return true;
    return Atlas.isRock(Atlas.sample(terrain.atlas, x, z, region));
  }

  // The foot of the ramp must meet the sand under the player, even on a steep dune.
  function patchHeight(p, distance, top, sand) {
    if (distance <= p.plateauRadius) return top;
    const t = (p.radius - distance) / (p.radius - p.plateauRadius);
    return sand + (top - sand) * t;
  }
  function groundHeight(terrain, x, z, y = Infinity) {
    if (terrain.caladan && onCaladan(x, z)) {
      return Math.max(CALADAN.waterline, terrain.caladan.ground(x - CALADAN.x, z - CALADAN.z, y));
    }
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
      if (terrain.sites?.some(p => Math.hypot(x-p.x,z-p.z) < p.radius + 50)) return false;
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
    // The original field IDs stay near the race. Extra fields favour open
    // sand outside the basin. Keep their placement deterministic on respawn.
    const frontier = type === "small" && id >= CONFIG.frontierStart;
    for (let i=0;i<10000;i++) {
      // A custom solo chart can paint over every outer sand field.
      const outer = frontier && i < 500;
      // Keep the original eight frontier fields in the 8 km sector. The
      // extra twelve populate the new 2 km border at the same density.
      const rim = id >= CONFIG.outerStart;
      const edge = (outer ? (rim ? CONFIG.worldSize : 8000) : CONFIG.raceSize) * 0.5 - 70;
      const x=randomRange(-edge,edge,rng),z=randomRange(-edge,edge,rng);
      if (outer) {
        if (Math.max(Math.abs(x), Math.abs(z)) < (rim ? 4000 : CONFIG.raceSize / 2) + 100) continue;
        const s = Atlas.sample(terrain.atlas, x, z, region);
        if (s.erg + s.bled < 0.94 || s.stone > 0.01 || cityWeight(terrain, x, z) > 0) continue;
      }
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
  // Inward speed of the sand underfoot. The warning builds to a collapse, then
  // the sand settles as the worm leaves. A jump carries the runner over the flow.
  function wormSandSpeed(distance, size, phase, timer, tuning) {
    const edge = tuning.wormPullRadius * size;
    if (distance >= edge || (phase !== "warning" && phase !== "breach")) return 0;
    const afterStrike = tuning.wormBreachDuration - tuning.wormStrikeDelay - tuning.wormStrikeWindow;
    const strength = phase === "warning"
      ? tuning.wormPullWarningStrength * Math.min(1, 1.25 - timer / tuning.wormWarningDuration)
      : tuning.wormPullBreachStrength * Math.min(1, timer / afterStrike);
    return strength * Math.sqrt(size) * (1 - distance / edge);
  }

  // How the worm comes up at a target moving at `speed`; roll and roll2 are random numbers in 0..1.
  // A "lunge" leads a runner (wormLeadPoint); "rise" and "gulp" settle on a spot early.
  function wormAttackStyle(speed, roll, roll2, tuning) {
    if (speed >= tuning.wormChaseMinSpeed && roll < tuning.wormChaseChance) return "lunge";
    return roll2 < 0.7 ? "rise" : "gulp";
  }
  // A ridden worm's speed for the rider's throttle: -1 slow (S), 0 steady, 1 fast (W), 2 spurred (Shift).
  function wormRideSpeed(throttle, tuning) {
    const factor = throttle === 2 ? tuning.wormRideSpur : throttle === 1 ? tuning.wormRideFast : throttle === -1 ? tuning.wormRideSlow : 1;
    return tuning.wormRideSpeed * factor;
  }
  // Turn the head along an arc. Blending opposite velocity vectors would
  // stop the worm and send its head straight back through its own body.
  // Worm energy is counted in seconds of travel at cruise. Spurring burns it faster, an eaten
  // spice patch adds to it, and a worm that is nearly spent slows down before it dives.
  const wormEnergyDrain = (throttle, tuning) => throttle === 2 ? tuning.wormEnergySpurDrain : 1;
  const wormTire = (energy, tuning) => energy >= tuning.wormTireSeconds ? 1
    : tuning.wormTireSlow + (1 - tuning.wormTireSlow) * Math.max(0, energy) / tuning.wormTireSeconds;
  const wormFeed = (energy, type, tuning) => Math.min(tuning.wormEnergyMax,
    energy + (type === 'plume' ? tuning.wormEnergyPlume : tuning.wormEnergySmall));
  // turn: how tightly this worm turns compared with the standard one (smaller worms turn tighter).
  function stepWormRide(worm, yaw, throttle, dt, tuning, energy = Infinity, turn = 1) {
    const { position, velocity } = worm;
    const speed = Math.hypot(velocity.x, velocity.z);
    const response = 1 - Math.exp(-1.5 * dt);
    const nextSpeed = speed + (wormRideSpeed(throttle, tuning) * wormTire(energy, tuning) - speed) * response;
    const currentYaw = speed > 0.5 ? Math.atan2(-velocity.x, -velocity.z) : yaw;
    const angle = Math.atan2(Math.sin(yaw - currentYaw), Math.cos(yaw - currentYaw));
    const maxTurn = Math.min(1.5, nextSpeed / (1.3 * tuning.wormBodyRadius)) * dt * turn;
    const heading = currentYaw + Math.max(-maxTurn, Math.min(maxTurn, angle * response));
    velocity.x = -Math.sin(heading) * nextSpeed;
    velocity.z = -Math.cos(heading) * nextSpeed;
    position.x += velocity.x * dt;
    position.z += velocity.z * dt;
  }
  // Where a lunge aims: ahead of the target by how far it will travel before the strike.
  function wormLeadPoint(target, velocity, seconds, maxLead) {
    let lx = velocity.x * seconds, lz = velocity.z * seconds;
    const lead = Math.hypot(lx, lz);
    if (lead > maxLead) { lx *= maxLead / lead; lz *= maxLead / lead; }
    return { x: target.x + lx, z: target.z + lz };
  }
  // Only the path actually travelled counts. Never extend the tail through the
  // player when a worm first appears, or connect a dive to its next surfacing.
  function recordWormTrail(trail, head, tuning) {
    const lead = trail[0];
    const gap = lead ? Math.hypot(head.x - lead.x, head.z - lead.z) : Infinity;
    if (gap > 180) trail.length = 0;
    if (gap < tuning.wormBodySpacing) return;
    trail.unshift({ x: head.x, z: head.z });
    if (trail.length > 19) trail.pop();
  }

  // Sweep the moving mouth between simulation ticks.
  function wormHeadContact(x, z, head, player, size, tuning) {
    const dx = head.x - x, dz = head.z - z;
    const d2 = dx * dx + dz * dz;
    const along = d2 ? Math.max(0, Math.min(1, ((player.x - x) * dx + (player.z - z) * dz) / d2)) : 0;
    const radius = tuning.wormMawRadius * size;
    return (player.x - x - along * dx) ** 2 + (player.z - z - along * dz) ** 2 <= radius * radius;
  }

  function wormBodyContact(head, trail, player, size, tuning) {
    let prev = head;
    for (let i = 0; i < trail.length; i++) {
      const tail = Math.max(0.34, Math.min(1, (20 - i) / 6));
      if (wormHeadContact(prev.x, prev.z, trail[i], player, size * tail, tuning)) return true;
      prev = trail[i];
    }
    return false;
  }

  // Choose a clear spot across the plateau from the strike. Keep the bank
  // (0, -10) and the training targets (-14, 7 and -16, 3) out of the way.
  function wormRespawnPoint(team, death) {
    const base = CONFIG.bases[team] || CONFIG.bases.fremen;
    const west = death.x > base.x, south = death.z < base.z;
    if (west && south) return { x: base.x - 4, z: base.z + 15 };
    return { x: base.x + (west ? -12 : 12), z: base.z + (south ? 12 : -12) };
  }

  return {Atlas, CONFIG, isBedrock, isOnBasePlatform, wormRespawnPoint, recordWormTrail, wormHeadContact, wormBodyContact, wormSandSpeed, wormAttackStyle, wormLeadPoint, wormRideSpeed, stepWormRide, wormEnergyDrain, wormTire, wormFeed, RAPTOR_PADS, aircraftPads, craftWeapons, CALADAN, CALADAN_SHIP, onCaladan, HEIGHLINER, heighlinerDeckHeight, heighlinerFloor, isOnHeighlinerDeck, isInsideHeighliner, mulberry32, createTerrain, duneHeight, patchHeight, groundHeight, spicePosition, initialNodes};
});
