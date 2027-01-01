// Arrakis and Caladan share one space, so a position alone says which world it is on.
// Caladan's islands are laid out round their own origin, which sits here, far east of the desert.
export const CALADAN = { x: 24576, z: 0, radius: 9200, waterline: -3.1 };

export function onCaladan(x, z) {
  return Math.hypot(x - CALADAN.x, z - CALADAN.z) < CALADAN.radius + 400;
}
