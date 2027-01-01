// Guild destinations are fixed by the port of departure. The only choice a
// traveller sends is the destination name. Distances are in world metres.
export function inGuildBay(ship, across, along, altitude) {
  return Math.abs(along) <= ship.deckHalfLength && Math.abs(across) < ship.deckHalfWidth &&
    altitude >= ship.deckY && altitude < ship.deckY + ship.holdHeight;
}

export function atNavigator(ship, p) {
  const nav = ship.navigatorPos;
  return Math.hypot(p.x - nav.x, p.y - nav.y, p.z - nav.z) < 24;
}

export function harbourGate(world, harbour) {
  return { x: world.CALADAN.x + harbour.arrival.x, y: harbour.deck, z: world.CALADAN.z + harbour.arrival.z };
}

export function passage(world, harbour, p, vehicle, mode) {
  const { HEIGHLINER: ship, CALADAN_SHIP: port } = world;
  const abroad = world.onCaladan(p.x, p.z);
  const across = abroad ? port.z - p.z : p.x - ship.x;
  const along = abroad ? p.x - port.x : p.z - ship.z;
  if (vehicle) {
    if (vehicle !== "lighter" || mode === "landed" || !inGuildBay(ship, across, along, p.y)) return null;
    if (abroad) return { to: "arrakis", mode: "landed", x: ship.x, y: ship.deckY, z: ship.z + ship.bay.z,
      yaw: ship.bay.side * Math.PI / 2 };
    return { to: "caladan", mode: "hover", x: port.x + ship.bay.z, y: ship.deckY + ship.bay.height / 2,
      z: port.z, yaw: 0 };
  }
  if (!abroad) {
    if (!atNavigator(ship, p)) return null;
    return { to: "caladan", ...harbourGate(world, harbour), yaw: Math.PI };
  }
  const gate = harbourGate(world, harbour);
  const atPort = Math.hypot(p.x - gate.x, p.z - gate.z) < 10 && Math.abs(p.y - gate.y) < 3;
  if (!atPort && !atNavigator(ship, { x: ship.x + across, y: p.y, z: ship.z + along })) return null;
  const nav = ship.navigatorPos;
  return { to: "arrakis", x: nav.x, y: nav.y, z: nav.z + 16, yaw: 0 };
}

export function airfield(world, { harbour, cove }) {
  const { x, z } = world.CALADAN;
  return [
    { id: "caladan-lighter", model: "lighter", x: x + harbour.pad.x, z: z + harbour.pad.z, yaw: harbour.orientation },
    { id: "caladan-harbour", model: "raptor", x: x + harbour.arrival.x - 21, z: z + harbour.pad.z, yaw: Math.PI },
    { id: "caladan-cove", model: "dragonfly-solo", x: x + cove.pad.x, z: z + cove.pad.z, yaw: 0 },
  ];
}
