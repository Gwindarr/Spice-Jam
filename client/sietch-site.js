import { MathUtils } from "three";

const { smoothstep, lerp } = MathUtils;
// Local X runs across the cliff, local Z points out toward the pass.
export const LOWER = { x: 34, z: 48, drop: 84 };
export const rampY = z => -LOWER.drop * MathUtils.clamp((z + 20) / 64, 0, 1);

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
  const note = site ? "Turn around to enter the sietch. Face the rising sand and hold Space or Jump to glide."
    : "Jump twice to glide. Coast into the rising sand to climb.";
  return { id: 2, x, z, yaw, pitch: -0.20, note, site };
}

// The outer skin remains solid above the passage. Only a sample below
// its ceiling can return the interior floor, including on the camera boom.
export function wallHeight(terrain, x, z, surface, feetY = Infinity) {
  const natural = GameWorld.duneHeight(terrain, x, z, surface);
  const site = terrain.overlook?.site;
  if (!site) return natural;
  const u = site.z - z, v = x - site.x;
  if (u < -36 || u > 60 || v < -56 || v > 114) return natural;
  const side = Math.abs(u - LOWER.x);
  const floor = insideFloor(site, x, z);
  if (Number.isFinite(floor) && feetY < floor + 16) return floor;

  // Blend raised rock over the galleries into the seeded strata. Keep
  // the last metre of the original launch lip completely untouched.
  const top = site.y + 26 + 2 * Math.sin(u * 0.4 + v * 0.18);
  const aboveHall = 1 - smoothstep(Math.max(Math.abs(u) - 14, -v - 35, v), 0, 17);
  const aboveCrossing = 1 - smoothstep(Math.max(Math.abs(u - 25) - 15, Math.abs(v + 26) - 7), 0, 16);
  const aboveRamp = 1 - smoothstep(Math.max(side - 7, -v - 21, v - LOWER.z), 0, 13);
  let h = lerp(natural, Math.max(natural, top), Math.max(aboveHall, aboveCrossing));
  h = lerp(h, Math.max(h, top + rampY(v)), aboveRamp);
  const entry = smoothstep(v, -4, 0) * (1 - smoothstep(v, 19, 24)) * (1 - smoothstep(Math.abs(u), 10, 18));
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
  const u = site.z - z, v = x - site.x;
  if (Math.abs(u) <= 12 && v >= -34 && v <= 0) return site.y;
  if (u >= 11 && u <= 40 && v >= -32 && v <= -20) return site.y;
  if (Math.abs(u - LOWER.x) <= 6 && v >= -20 && v <= LOWER.z) return site.y + rampY(v);
  return -Infinity;
}
