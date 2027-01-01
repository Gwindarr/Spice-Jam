// Arrakis and Caladan share one space, so a position alone says which world it is on.
// Caladan's islands are laid out round their own origin, which sits here, far east of the desert.
export const CALADAN = { x: 24576, z: 0, radius: 9200, waterline: -3.1 };

export function onCaladan(x, z) {
  return Math.hypot(x - CALADAN.x, z - CALADAN.z) < CALADAN.radius + 400;
}

// Set once the islands are built. Until then Caladan has no ground to stand on.
export const caladan = { world: null };

export function caladanGround(x, z, y = Infinity) {
  return caladan.world ? caladan.world.ground(x, z, y) : -Infinity;
}

// What someone on foot stands on: rock, a deck, or the water they float in.
export function caladanFooting(x, z, y = Infinity) {
  return Math.max(caladanGround(x, z, y), CALADAN.waterline);
}

// On foot, rock that rises faster than a stride is a wall, and the sea has an edge.
export function caladanStep(from, to, velocity) {
  const limit = from.y + 1.7;
  if (caladanFooting(to.x, to.z, to.y) > limit) {
    if (caladanFooting(to.x, from.z, to.y) <= limit) {
      to.z = from.z;
      velocity.z = 0;
    } else if (caladanFooting(from.x, to.z, to.y) <= limit) {
      to.x = from.x;
      velocity.x = 0;
    } else {
      to.x = from.x;
      to.z = from.z;
      velocity.x = velocity.z = 0;
    }
  }
  const out = Math.hypot(to.x - CALADAN.x, to.z - CALADAN.z) / (CALADAN.radius - 8);
  if (out > 1) {
    to.x = CALADAN.x + (to.x - CALADAN.x) / out;
    to.z = CALADAN.z + (to.z - CALADAN.z) / out;
  }
}

// Afloat rather than standing: the sea bed is out of reach below.
export function inCaladanWater(x, z, y) {
  return onCaladan(x, z) && y <= CALADAN.waterline + 0.4 && caladanGround(x, z, y) < CALADAN.waterline;
}
