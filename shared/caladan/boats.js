// Boat positions use island coordinates. Only the helmsman's position in
// playerMoved uses global coordinates.
export const maxBoatSpeed = 65;
export const boatDraft = -1.6;

export function moorings({ harbour, cove }) {
  return [
    { id: "quay", x: harbour.pad.x + 48, z: harbour.pad.z + 32, yaw: -Math.PI / 2 },
    { id: "cove", x: cove.berth.x, z: cove.berth.z, yaw: cove.seaward },
  ];
}

export function canBoard(harbour, p, boat) {
  const range = Math.hypot(p.x - boat.x, p.z - boat.z);
  return Math.hypot(range, p.y - 2) <= 18 ||
    (range < 24 && Math.abs(p.y - harbour.deck) < 1 && harbour.onApron(p.x, p.z));
}

export function disembark(ground, p, yaw) {
  for (const side of [1, -1]) {
    const x = p.x + side * 7 * Math.cos(yaw), z = p.z - side * 7 * Math.sin(yaw);
    if (ground(x, z, 2) < 1) return { x, y: 1, z };
  }
  return { x: p.x, y: 1, z: p.z };
}
