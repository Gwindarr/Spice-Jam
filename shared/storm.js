// The Coriolis storm, shared by the server and the page. A storm is a small plain record;
// everything about where it is and how hard it blows is worked out from that record and its
// age, so the server only announces a storm when it starts or ends.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GameStorm = factory();
})(typeof self !== "undefined" ? self : this, function () {
  // The prevailing wind over the map (the same one that drives the sand veils).
  const WIND = (() => { const n = Math.hypot(0.92, 0.39); return { x: 0.92 / n, z: 0.39 / n }; })();

  const CEILING_FULL = 240;   // full strength up to this height...
  const CEILING_CLEAR = 440;  // ...and none above this, so a craft can climb over the top
  const EXPOSED = 0.35;       // intensity at which the open desert starts to hurt
  const PEAK_DPS = 7;         // health lost per second in the open at full strength
  const TOP = 520;            // how tall the wall is drawn

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (v, a, b) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  // A round storm cell that travels down the wind and off the far side of the map. `offset`
  // moves its track sideways (to the left of the wind is negative), so it can be sent over one spot.
  // It is wider than the map, so from the ground its edge is a wall from horizon to horizon:
  // there is no going round it, only shelter, or over the top.
  function cell({ id = 1, dirX = WIND.x, dirZ = WIND.z, speed = 50, radius = 3200, offset = 0 } = {}) {
    const reach = 2300 + radius;
    return { id, kind: "cell", dirX, dirZ, speed, radius, offset, from: -reach, to: reach, edge: 220 };
  }
  // A cell whose centre will pass over (x, z).
  function cellOver(x, z, options = {}) {
    const { dirX = WIND.x, dirZ = WIND.z } = options;
    return cell({ ...options, offset: z * dirX - x * dirZ });
  }
  // A storm everywhere except a circle that closes on a point. Not offered in play yet.
  function ring({ id = 1, x = 0, z = 0, radius = 2600, final = 150, speed = 12, edge = 180 } = {}) {
    return { id, kind: "ring", x, z, radius, final, speed, edge };
  }
  // Seconds until the storm has gone. A ring stays until it is cleared.
  function lifetime(storm) {
    return storm.kind === "cell" ? (storm.to - storm.from) / storm.speed : Infinity;
  }
  // The middle of the storm (a ring's does not move), in out.x, out.z.
  function centre(storm, age, out = {}) {
    if (storm.kind === "ring") { out.x = storm.x; out.z = storm.z; return out; }
    const along = storm.from + storm.speed * age;
    out.x = storm.dirX * along - storm.dirZ * storm.offset;
    out.z = storm.dirZ * along + storm.dirX * storm.offset;
    return out;
  }
  // A ring's safe radius at this age.
  function front(storm, age) {
    return Math.max(storm.final, storm.radius - storm.speed * age);
  }
  // The age at which a cell's centre is nearest (x, z).
  function ageAtPeak(storm, x, z) {
    return (x * storm.dirX + z * storm.dirZ - storm.from) / storm.speed;
  }

  // The storm at one point: intensity 0..1, and `wall`, the distance from the point to the
  // storm's wall (negative inside the storm). `out` is reused when given.
  const middle = {};
  function sample(storm, x, y, z, age, out = {}) {
    out.intensity = 0;
    out.wall = Infinity;
    if (!storm || age < 0 || age > lifetime(storm)) return out;
    centre(storm, age, middle);
    const distance = Math.hypot(x - middle.x, z - middle.z);
    // Inside a cell is the storm; outside a ring is the storm. The air thickens just before the wall.
    out.wall = storm.kind === "cell" ? distance - storm.radius : front(storm, age) - distance;
    out.intensity = smooth(40 - out.wall, 0, storm.edge) * (1 - smooth(y, CEILING_FULL, CEILING_CLEAR));
    return out;
  }

  // Health lost per second by someone in the open at this intensity.
  function damageRate(intensity) {
    return PEAK_DPS * smooth(intensity, EXPOSED, 0.9);
  }

  // The direction the wind blows at a point, as a unit vector in out.x, out.z.
  function windAt(storm, x, z, out = {}) {
    if (storm.kind === "cell") { out.x = storm.dirX; out.z = storm.dirZ; return out; }
    const dx = storm.x - x, dz = storm.z - z, d = Math.hypot(dx, dz) || 1;
    out.x = dx / d; out.z = dz / d;
    return out;
  }

  // Shelter the server and the page can agree on: ground or rock standing between you and
  // the wind. `world` is GameWorld; `feet` is the height of the person's feet. The page also
  // counts walls it can see (see client/world/arrakis/storm.js); the server cannot, so it is the stricter one.
  const wind = {};
  function sheltered(storm, world, terrain, x, feet, z) {
    windAt(storm, x, z, wind);
    // Steep ground upwind: a cliff, a rock plateau or the slip face of a big dune. An ordinary dune is no shelter.
    for (const reach of [8, 16, 26, 38]) {
      if (world.groundHeight(terrain, x - wind.x * reach, z - wind.z * reach) > feet + 5 + reach * 0.4) return true;
    }
    // Rock upwind. A patch of low rock breaks the wind close in. A landmark formation does
    // only if it is a solid one (a wall, a horseshoe, a mesa or an outcrop): the wind goes
    // straight through spires, arches, needles and stacks. Inside a horseshoe is always calm.
    for (const p of terrain.rockPatches || []) {
      const f = p.formation;
      if (f && !f.shelter) continue;
      const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz);
      if (f && f.kind === "horseshoe" && d < f.radius * 0.5) return true;
      if (d < (f ? f.radius + 34 : p.radius + 22) && dx * wind.x + dz * wind.z < -d * 0.35) return true;
    }
    const c = terrain.city;
    return Boolean(c && Math.abs(x - c.x) < c.halfX && Math.abs(z - c.z) < c.halfZ);
  }

  return { WIND, CEILING_FULL, CEILING_CLEAR, EXPOSED, PEAK_DPS, TOP, cell, cellOver, ring, lifetime, centre, front, ageAtPeak, sample, damageRate, windAt, sheltered };
});
