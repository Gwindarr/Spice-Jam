// A swimmer can reach a quay directly ahead, then climb vertically up its
// face. The server checks the same lip before accepting the climb over water.
export const shoreReach = 2.5;
export const shoreSpeed = 12;

export function nearbyLedge(ground, x, z, y, maxHeight, yaw) {
  const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
  for (let reach = .4; reach <= shoreReach; reach += .4) {
    const u = x + dx * reach, v = z + dz * reach;
    const h = ground(u, v, y);
    if (h < y + 1.5) continue;
    return h <= maxHeight ? { x: u, y: h, z: v } : null;
  }
  return null;
}
