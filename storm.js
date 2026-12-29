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

  // A storm that sweeps across the whole map along the wind and off the far side.
  // `along` measures distance down the wind from the middle of the map.
  function sweep({ id = 1, dirX = WIND.x, dirZ = WIND.z, speed = 40, depth = 1600, from = -3300, to = 3300 } = {}) {
    return { id, kind: "sweep", dirX, dirZ, speed, depth, from, to };
  }
  // A storm everywhere except a circle that closes on a point. Not offered in play yet.
  function ring({ id = 1, x = 0, z = 0, radius = 2600, final = 150, speed = 12, edge = 180 } = {}) {
    return { id, kind: "ring", x, z, radius, final, speed, edge };
  }
  // Seconds until the storm has gone. A ring stays until it is cleared.
  function lifetime(storm) {
    return storm.kind === "sweep" ? (storm.to + storm.depth - storm.from) / storm.speed : Infinity;
  }
  // Where the leading wall stands, as a distance down the wind (sweep) or a radius (ring).
  function front(storm, age) {
    return storm.kind === "sweep" ? storm.from + storm.speed * age : Math.max(storm.final, storm.radius - storm.speed * age);
  }
  // The age at which the thick of a sweep is over (x, z).
  function ageAtPeak(storm, x, z) {
    return (x * storm.dirX + z * storm.dirZ + storm.depth * 0.35 - storm.from) / storm.speed;
  }

  // The storm at one point: intensity 0..1, and `wall`, the distance the wall still has to
  // travel to reach it (negative once it has passed over). `out` is reused when given.
  function sample(storm, x, y, z, age, out = {}) {
    out.intensity = 0;
    out.wall = Infinity;
    if (!storm || age < 0 || age > lifetime(storm)) return out;
    let strength;
    if (storm.kind === "sweep") {
      const behind = front(storm, age) - (x * storm.dirX + z * storm.dirZ);
      out.wall = -behind;
      const u = behind / storm.depth;
      // The wall is abrupt; the tail thins out slowly.
      strength = u <= 0 || u >= 1 ? 0 : smooth(u, 0, 0.1) * (1 - smooth(u, 0.6, 1));
    } else {
      const outside = Math.hypot(x - storm.x, z - storm.z) - front(storm, age);
      out.wall = -outside;
      strength = smooth(outside, 0, storm.edge);
    }
    out.intensity = strength * (1 - smooth(y, CEILING_FULL, CEILING_CLEAR));
    return out;
  }

  // Health lost per second by someone in the open at this intensity.
  function damageRate(intensity) {
    return PEAK_DPS * smooth(intensity, EXPOSED, 0.9);
  }

  // The direction the wind blows at a point, as a unit vector in out.x, out.z.
  function windAt(storm, x, z, out = {}) {
    if (storm.kind === "sweep") { out.x = storm.dirX; out.z = storm.dirZ; return out; }
    const dx = storm.x - x, dz = storm.z - z, d = Math.hypot(dx, dz) || 1;
    out.x = dx / d; out.z = dz / d;
    return out;
  }

  // Shelter the server and the page can agree on: ground or rock standing between you and
  // the wind. `world` is GameWorld; `feet` is the height of the person's feet. The page also
  // counts walls it can see (see client/storm.js); the server cannot, so it is the stricter one.
  const wind = {};
  function sheltered(storm, world, terrain, x, feet, z) {
    windAt(storm, x, z, wind);
    // Steep ground upwind: a cliff, a rock plateau or the slip face of a big dune. An ordinary dune is no shelter.
    for (const reach of [8, 16, 26, 38]) {
      if (world.groundHeight(terrain, x - wind.x * reach, z - wind.z * reach) > feet + 5 + reach * 0.4) return true;
    }
    // A rock formation upwind: its spires are not in the height map.
    for (const p of terrain.rockPatches || []) {
      const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz);
      if (d < p.radius + 22 && dx * wind.x + dz * wind.z < -d * 0.35) return true;
    }
    const c = terrain.city;
    return Boolean(c && Math.abs(x - c.x) < c.halfX && Math.abs(z - c.z) < c.halfZ);
  }

  return { WIND, CEILING_FULL, CEILING_CLEAR, EXPOSED, PEAK_DPS, TOP, sweep, ring, lifetime, front, ageAtPeak, sample, damageRate, windAt, sheltered };
});
