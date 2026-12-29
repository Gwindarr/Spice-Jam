import { MathUtils } from "three";

const { smoothstep, lerp } = MathUtils;
// Local X runs across the cliff, local Z points out toward the pass.
export const LOWER = { x: 34, z: 48, drop: 84 };
export const rampY = z => -LOWER.drop * MathUtils.clamp((z + 20) / 64, 0, 1);

// Everything below is in the sietch's own frame: u runs across the cliff,
// v points out toward the pass, heights are relative to the upper floor.
// The two door seals: a cleft this wide and tall, closed by a rock plug at v.
export const DOORS = [
  // v is where the seal stands; face is where the cliff in front of it meets the ground.
  { u: 0, y: 0, v: 1.55, face: 3.5, half: 2, height: 6.8 },
  { u: LOWER.x, y: -LOWER.drop, v: 45.2, face: LOWER.z, half: 2, height: 6.8 },
];
// The lookout sits beside the hall, up a stair. Its slit looks over the pass.
export const LOOKOUT = { y: 11, u0: -24, u1: -13.5, v0: -9, v1: -1.5, slit: [12.5, 13.4] };
export const lookoutStairY = v => LOOKOUT.y * MathUtils.clamp((v + 29) / 20, 0, 1);
// Quarters run north from the gallery. A second stair drops to the water cache.
export const CACHE = { y: -14, u0: 94, u1: 122, v0: -40, v1: -12, pool: [99, 117, -35, -17], depth: 0.7 };
export const cacheStairY = u => CACHE.y * MathUtils.clamp((u - 70) / 24, 0, 1);
export const CELLS = [[48, 56, -24, -15], [60, 68, -24, -15], [48, 56, -37, -28], [60, 68, -37, -28]];

// The walkable floor at a spot, with the headroom that counts as being inside.
const spot = { y: 0, clear: 16 };
function room(u, v) {
  spot.clear = 16;
  if (Math.abs(u) <= 12 && v >= -34 && v <= 0) return (spot.y = 0, spot);
  if (u >= 11 && u <= 40 && v >= -32 && v <= -20) return (spot.y = 0, spot);
  if (Math.abs(u - LOWER.x) <= 6 && v >= -20 && v <= LOWER.z) return (spot.y = rampY(v), spot);
  // The cleft through the rock face in front of the upper door.
  if (Math.abs(u) <= DOORS[0].half && v > 0 && v <= 4.2) return (spot.y = 0, spot.clear = 7.5, spot);
  spot.clear = 7;
  // Lookout wing: a landing off the hall, the stair and the room at its head.
  if (u >= -18 && u <= -12 && v >= -33 && v <= -29) return (spot.y = 0, spot);
  if (u >= -18 && u <= -14 && v > -29 && v < LOOKOUT.v0) return (spot.y = lookoutStairY(v), spot);
  if (u >= LOOKOUT.u0 && u <= LOOKOUT.u1 && v >= LOOKOUT.v0 && v <= LOOKOUT.v1) return (spot.y = LOOKOUT.y, spot);
  // Quarters: the passage from the gallery, its spine and four cells.
  if (u > 40 && u <= 70 && v >= -28 && v <= -24) return (spot.y = 0, spot);
  for (const [u0, u1, v0, v1] of CELLS) {
    if (u >= u0 && u <= u1 && v >= v0 && v <= v1) return (spot.y = 0, spot);
  }
  if (u > 70 && u < CACHE.u0 && v >= -28 && v <= -24) return (spot.y = cacheStairY(u), spot);
  if (u >= CACHE.u0 && u <= CACHE.u1 && v >= CACHE.v0 && v <= CACHE.v1) {
    const [p0, p1, q0, q1] = CACHE.pool;
    spot.clear = 12;
    spot.y = CACHE.y - (u > p0 && u < p1 && v > q0 && v < q1 ? CACHE.depth : 0);
    return spot;
  }
  return null;
}
const cover = (u, v, u0, u1, v0, v1, fade) => 1 - smoothstep(Math.max(u0 - u, u - u1, v0 - v, v - v1), 0, fade);

// The pass meanders with the seed. Place the survey pin on an exposed
// ledge with stable footing, a clear camera boom and a view into the gap.
export function wallOverlook(terrain) {
  const yaw = -Math.PI / 2;
  const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
  const surface = {};
  let best = -Infinity, x = -432, z = -3022;
  for (let j = -3080; j <= -2710; j += 4) {
    for (let i = -476; i <= -304; i += 4) {
      const y = GameWorld.duneHeight(terrain, i, j, surface);
      if (surface.wall < 0.52 || y < 155 || y > 285) continue;
      const rise = (forward, side = 0) => GameWorld.duneHeight(terrain,
        i + dx * forward - dz * side, j + dz * forward + dx * side) - y;
      const footing = Math.max(Math.abs(rise(2)), Math.abs(rise(-2)), Math.abs(rise(0, 2)), Math.abs(rise(0, -2)));
      const obstruction = Math.max(0, rise(-9, 1.8) - 2, rise(-5, 1) - 2);
      const score = Math.min(80, -rise(38)) + Math.min(20, -rise(7))
        - 15 * footing - 30 * obstruction - 0.28 * Math.abs(y - 220);
      if (score > best) {
        best = score;
        x = i;
        z = j;
      }
    }
  }
  const site = Number.isFinite(best) ? { x: x - 25, y: GameWorld.duneHeight(terrain, x, z), z } : null;
  const note = "Hold Space or Jump to glide. Coast into the rising sand to climb.";
  return { id: 2, x, z, yaw, pitch: -0.20, note, site };
}

// The outer skin remains solid above the passage. Only a sample below
// its ceiling can return the interior floor, including on the camera boom.
export function wallHeight(terrain, x, z, surface, feetY = Infinity) {
  const natural = GameWorld.duneHeight(terrain, x, z, surface);
  const site = terrain.overlook?.site;
  if (!site) return natural;
  const u = site.z - z, v = x - site.x;
  if (u < -48 || u > 142 || v < -62 || v > 114) return natural;
  const side = Math.abs(u - LOWER.x);
  const inside = room(u, v);
  if (inside && feetY < site.y + inside.y + inside.clear) return site.y + inside.y;

  // Blend raised rock over the galleries into the seeded strata. Keep
  // the last metre of the original launch lip completely untouched.
  const top = site.y + 26 + 2 * Math.sin(u * 0.4 + v * 0.18);
  const aboveHall = 1 - smoothstep(Math.max(Math.abs(u) - 14, -v - 35, v), 0, 17);
  const aboveCrossing = 1 - smoothstep(Math.max(Math.abs(u - 25) - 15, Math.abs(v + 26) - 7), 0, 16);
  const aboveRamp = 1 - smoothstep(Math.max(side - 7, -v - 21, v - LOWER.z), 0, 13);
  let h = lerp(natural, Math.max(natural, top), Math.max(aboveHall, aboveCrossing));
  // Rock over the lookout wing, the quarters and the water cache: only as much as each
  // needs to stay buried, with an uneven crown, and nothing at all where the Wall is already higher.
  const crown = site.y + 2.5 * Math.sin(u * 0.13 + 1.7 * Math.sin(v * 0.09)) + 1.5 * Math.sin(v * 0.21 + u * 0.05);
  const bury = (need, amount) => { h = lerp(h, Math.max(h, crown + need), amount); };
  bury(21, cover(u, v, -26, -11, -35, -1, 9));
  bury(10, cover(u, v, 38, 71, -39, -13, 10));
  bury(lerp(10, 2.5, smoothstep(u, 70, 96)), cover(u, v, 69, 124, -42, -10, 10));
  h = lerp(h, Math.max(h, top + rampY(v)), aboveRamp);
  const entry = smoothstep(v, 0.5, 3.5) * (1 - smoothstep(v, 19, 24)) * (1 - smoothstep(Math.abs(u), 10, 18));
  h = lerp(h, site.y, entry);
  // Two hand-climbing pitches with a rest and a flat approach. Without
  // the apron a seeded ridge can rise above the first handhold.
  const ledge = 1 - smoothstep(side, 6, 13);
  const apron = smoothstep(v, LOWER.z - 4, LOWER.z) * (1 - smoothstep(v, 93, 114));
  const shelf = site.y - LOWER.drop;
  const foot = Math.max(16, shelf - 90);
  const pitches = lerp(shelf - 50 * smoothstep(v, 63, 72), foot, smoothstep(v, 77, 87));
  if (surface && apron * ledge > 0.5) {
    surface.cliff = 1;
    surface.stone = 1;
  }
  return lerp(h, pitches, apron * ledge);
}

export function insideFloor(site, x, z) {
  const inside = room(site.z - z, x - site.x);
  return inside ? site.y + inside.y : -Infinity;
}
