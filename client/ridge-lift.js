// The same windward face feeds the flight model and the visible sand currents.
// Wind is a unit vector in the ground plane, pointing downwind.
import { MathUtils } from "three";

const { smoothstep } = MathUtils;
export const MAX_RIDGE_LIFT = 2.5; // m/s at full gust
export const RIDGE_FETCH = 80; // metres from the face to the approaching air
const LIFT_RANGE = 168; // room to catch the current before reaching the wall
const surface = {};

export function sampleWindwardFace(terrain, wind, x, z, face) {
  face.height = GameWorld.duneHeight(terrain, x, z, surface);
  face.strength = 0;
  if (surface.cliff < 0.54) return;
  face.foot = GameWorld.duneHeight(terrain, x - RIDGE_FETCH * wind.x, z - RIDGE_FETCH * wind.y);
  face.strength = smoothstep(face.height - face.foot, 45, 115);
}

const face = {};
export function sampleRidgeLift(terrain, position, wind, gust) {
  const { x, y, z } = position;
  if (gust <= 0 || Math.max(Math.abs(x), Math.abs(z)) + LIFT_RANGE < GameWorld.Atlas.CORE / 2) return 0;

  // Look along the wind, independent of the pilot's heading. A broad band
  // in front of a steep rise gives room to bank parallel to the cliff.
  const ground = GameWorld.duneHeight(terrain, x, z);
  let best = 0;
  for (let d = 16; d < LIFT_RANGE; d += 16) {
    sampleWindwardFace(terrain, wind, x + d * wind.x, z + d * wind.y, face);
    const above = y - face.height;
    if (face.strength > 0) {
      const reach = smoothstep(d, 12, 62) * (1 - smoothstep(d, 96, LIFT_RANGE));
      const band = smoothstep(above, -122, -52) * (1 - smoothstep(above, 5, 58));
      const exposed = smoothstep(face.height - ground, 10, 48);
      best = Math.max(best, face.strength * reach * band * exposed);
    }
    // Don't borrow lift from a second ridge through intervening rock.
    if (above < -12 || best === 1) break;
  }
  return MAX_RIDGE_LIFT * gust * best * smoothstep(y - ground, 15, 60);
}

// A coasting wing in rising air can still fly straight into the rock.
// Check about three seconds of flight ahead. If blocked, compare the
// terrain at the ends of two quarter turns, preferring the downwind exit.
export function ridgeBank(terrain, { x, y, z }, wind, yaw, bank, speed) {
  const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
  const reach = Math.min(144, speed * 3.4);
  for (let d = 16; d <= reach; d += 16) {
    const height = GameWorld.duneHeight(terrain, x + dx * d, z + dz * d);
    if (height < y - 25) continue;

    // Keep the turn stable across individual rock outcrops.
    if (Math.abs(bank) > 0.1) return Math.sign(bank);
    const radius = speed * 1.2; // includes the time to roll into the turn
    const tx = x + dx * radius, tz = z + dz * radius;
    const left = GameWorld.duneHeight(terrain, tx + dz * radius, tz - dx * radius);
    const right = GameWorld.duneHeight(terrain, tx - dz * radius, tz + dx * radius);
    const crosswind = dx * wind.y - dz * wind.x;
    return left - right + crosswind * RIDGE_FETCH >= 0 ? 1 : -1;
  }
  return 0;
}
