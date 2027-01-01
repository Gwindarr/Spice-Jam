// The same windward face feeds the flight model and the visible sand currents.
// Wind is a unit vector in the ground plane, pointing downwind.
import { MathUtils } from "three";

const { smoothstep } = MathUtils;
export const MAX_RIDGE_LIFT = 26; // m/s at full gust
export const RIDGE_FETCH = 80; // metres from the face to the approaching air
const LIFT_RANGE = 216; // room to catch the current before reaching the wall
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

  // Follow the wind to the first exposed face, regardless of flight heading.
  // Air starts rising ahead of the rock and spills a short way over its lip.
  const ground = GameWorld.duneHeight(terrain, x, z);
  let best = 0;
  for (let d = 0; d < LIFT_RANGE; d += 16) {
    sampleWindwardFace(terrain, wind, x + d * wind.x, z + d * wind.y, face);
    const above = y - face.height;
    if (face.strength > 0) {
      const reach = 1 - smoothstep(d, 132, LIFT_RANGE);
      const band = smoothstep(above, -160, -70) * (1 - smoothstep(above, 40, 90));
      best = Math.max(best, face.strength * reach * band);
    }
    // Don't borrow lift from a second ridge through intervening rock.
    if (above < -12 || best === 1) break;
  }
  // The weather varies from a steady breeze (0.12) to a full gust (1).
  const flow = smoothstep(gust, 0, 0.12) * (0.81 + 0.19 * gust);
  return MAX_RIDGE_LIFT * flow * best * smoothstep(y - ground, 15, 42);
}
