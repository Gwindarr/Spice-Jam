// A smugglers' anchorage in the South Spires, far from the keep. A ring of
// crags encloses a lagoon. Boats come in round a rock that screens the one
// sea gap. Thopters drop in over the cliffs to the landing deck.
// All distances in metres. Local +Z points out through the gap, to open sea.
import { Vector3 } from "three";
import { skiffDeck } from "./skiff.js";

const { sin, cos, PI, hypot, abs } = Math;
const TAU = PI * 2;

export const hideout = {
  x: 1400,
  z: 6400,
  ring: 235,     // from the lagoon's centre to the middle of the cliffs
  crags: 10,     // one slot is left open for the gap
  screen: 230,   // how far outside the ring the screening rock stands
  deck: 7,       // height of the timber deck and pier above the water
};

// Adjacent planks share an edge even after converting from world coordinates.
const inside = (x, z, w, d) => abs(x) <= w / 2 + 1e-6 && abs(z) <= d / 2 + 1e-6;

// Runs with the other coasts, before the islands are indexed and meshed.
export function buildHideoutCoast(island) {
  const { x, z, ring, crags, screen } = hideout;
  for (let k = 1; k < crags; k++) {
    const a = (k * TAU) / crags;
    // Lower, narrower rock at the two lips of the gap, so the gap stays open.
    const lip = k === 1 || k === crags - 1;
    const size = lip ? 84 : 100 + 9 * sin(k * 2.3);
    island(x + ring * sin(a), z + ring * cos(a), size, size, lip ? 118 : 165 + 70 * abs(sin(k * 1.7)));
  }
  island(x, z + ring + screen, 185, 66, 185);
}

export function coveLayout() {
  const { x: cx, z: cz, deck } = hideout;
  const solids = [], supports = [];
  const solid = (x, z, w, d, top) => solids.push({ x, z, w, d, top });

  // The deck stands on piles against the north shore. The pier runs out from it.
  const yard = { x: 0, z: -118, w: 86, d: 64 };
  const pier = { x: 18, z: -62, w: 7, d: 52 };
  const pad = { x: -22, z: -112, r: 15 };
  const sheds = [[22, -138, 26, 14, 6.5], [-8, -141, 16, 9, 5], [34, -112, 10, 12, 4.2]];
  for (const [x, z, w, d, h] of sheds) solid(x, z, w + 1, d + 1, deck + h + 0.7);
  const crates = [
    [6, -104, 3],
    [11, -108, 2],
    [26, -96, 2],
    [-2, -122, 1],
    [15, -92, 1],
  ];
  for (const [x, z, n] of crates) solid(x, z, 3, 3, deck + n * 2.2);
  const mooring = new Vector3(cx - 6.5, 1.4, cz + pier.z + 8);
  // Walk down from the pier, or swim up from either end. The bottom
  // treads are submerged so the swimmer's feet can reach the first one.
  const landing = { x: -1, z: pier.z + 2.5, width: 5.2, depth: 5.6, y: 2.8 };
  const stairs = [];
  function tread(x, z, w, d, top) {
    stairs.push({ x, z, w, d, top });
  }
  const { x, z, width, depth, y } = landing;
  tread(x, z, width, depth, y);
  const steps = 20;
  const run = (pier.x - pier.w / 2 - (x + width / 2)) / steps;
  for (let i = 0; i < steps; i++) {
    const mid = x + width / 2 + (i + 0.5) * run;
    const top = y + (deck - y) * (i + 1) / steps;
    tread(mid, z, run, depth, top);
    if (i % 7 === 4) supports.push({ mid, top });
  }
  for (const side of [-1, 1]) {
    const edge = z + side * depth / 2;
    for (let i = 0; i < 18; i++)
      tread(x, edge + side * (i + 0.5) * 0.8, width, 0.8, y - (i + 1) / 3);
  }
  function onDeck(x, z) {
    const u = x - cx,
      v = z - cz;
    return inside(u - yard.x, v - yard.z, yard.w, yard.d) || inside(u - pier.x, v - pier.z, pier.w, pier.d);
  }
  function ground(x, z) {
    const u = x - cx,
      v = z - cz;
    if (!onDeck(x, z)) {
      if (abs(u) > pier.x || abs(v - pier.z) > pier.d / 2) return -Infinity;
      for (const step of stairs)
        if (inside(u - step.x, v - step.z, step.w, step.d)) return step.top;
      return mooring.y + skiffDeck(x - mooring.x, z - mooring.z);
    }
    let h = deck;
    for (const b of solids) if (inside(u - b.x, v - b.z, b.w, b.d)) h = Math.max(h, b.top);
    return h;
  }
  return {
    deck, yard, pier, landing, mooring, sheds, crates, stairs, supports, helipad: pad,
    ground,
    onDeck,
    // Inside the ring of cliffs, at any height a thopter flies.
    within: (x, z) => hypot(x - cx, z - cz) < hideout.ring,
    start: new Vector3(cx + 4, deck + 2.3, cz - 96),
    pad: new Vector3(cx + pad.x, deck, cz + pad.z),
    // Where a boat casts off: clear of the pier head, bow to the gap.
    berth: new Vector3(cx + pier.x, 2, cz + pier.z + pier.d / 2 + 16),
    seaward: PI,
  };
}
