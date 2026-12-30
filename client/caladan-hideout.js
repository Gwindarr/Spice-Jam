// A smugglers' anchorage in the South Spires, far from the keep. A ring of
// crags encloses a lagoon. Boats come in round a rock that screens the one
// sea gap. Thopters drop in over the cliffs to the landing deck.
// All distances in metres. Local +Z points out through the gap, to open sea.
import * as THREE from "three";
import { addLampHalos } from "./caladan-spray.js";
import { reflectOvercast } from "./caladan-wet.js";
import { createBoat } from "./caladan-boats.js";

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

const timber = 0x211c18,
  plank = 0x2b2520,
  tar = 0x141618,
  canvas = 0x30352f,
  crate = 0x3a3024,
  amber = 0xff9436;
const inside = (x, z, w, d) => abs(x) <= w / 2 && abs(z) <= d / 2;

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

export function buildHideout(scene, batch) {
  const { x: cx, z: cz, deck } = hideout;
  const slabs = [],
    lights = [],
    solids = [];
  const box = (x, y, z, w, h, d, c, yaw = 0) => slabs.push([cx + x, y, cz + z, w, h, d, c, yaw]);
  const glow = (x, y, z, w, h, d) => lights.push([cx + x, y, cz + z, w, h, d, amber]);
  const solid = (x, z, w, d, top) => solids.push({ x, z, w, d, top });

  // The deck stands on piles against the north shore. The pier runs out from it.
  const yard = { x: 0, z: -118, w: 86, d: 64 };
  const pier = { x: 18, z: -62, w: 7, d: 52 };
  const pad = { x: -22, z: -112, r: 15 };
  for (const part of [yard, pier]) {
    box(part.x, deck - 0.4, part.z, part.w, 0.8, part.d, plank);
    for (let u = -part.w / 2 + 2; u <= part.w / 2 - 1; u += part.w > 10 ? 9.1 : 3)
      for (let v = -part.d / 2 + 2; v <= part.d / 2 - 1; v += 8)
        box(part.x + u, deck / 2 - 6, part.z + v, 0.9, deck + 12, 0.9, tar);
  }
  // The landing circle: a darker round of planking with lamps on its rim.
  for (let k = 0; k < 14; k++) {
    const a = (k * TAU) / 14;
    box(pad.x + (pad.r - 1.6) * sin(a), deck + 0.06, pad.z + (pad.r - 1.6) * cos(a), 6.4, 0.12, 1.1, timber, a);
    if (k % 2 === 0) glow(pad.x + pad.r * sin(a), deck + 0.45, pad.z + pad.r * cos(a), 0.5, 0.5, 0.5);
  }
  // Sheds along the cliff foot, a lookout post and stacked cargo.
  function shed(x, z, w, d, h, roof) {
    box(x, deck + h / 2, z, w, h, d, timber);
    box(x, deck + h + 0.35, z, w + 1.6, 0.7, d + 1.6, roof);
    glow(x - w / 2 + 2.2, deck + 2.6, z + d / 2 + 0.12, 1.1, 1.5, 0.12);
    solid(x, z, w + 1, d + 1, deck + h + 0.7);
  }
  shed(22, -138, 26, 14, 6.5, tar);
  shed(-8, -141, 16, 9, 5, canvas);
  shed(34, -112, 10, 12, 4.2, canvas);
  for (const [x, z, n] of [
    [6, -104, 3],
    [11, -108, 2],
    [26, -96, 2],
    [-2, -122, 1],
    [15, -92, 1],
  ]) {
    for (let j = 0; j < n; j++) box(x + j * 0.3, deck + 1.1 + j * 2.2, z, 2.4 - j * 0.2, 2.2, 2.4 - j * 0.2, crate, j * 0.4);
    solid(x, z, 3, 3, deck + n * 2.2);
  }
  for (const [x, z] of [
    [pier.x - 3.2, pier.z + 25],
    [pier.x + 3.2, pier.z + 25],
    [pier.x - 3.2, pier.z],
    [-40, -90],
    [40, -90],
  ]) {
    box(x, deck + 1.7, z, 0.35, 3.4, 0.35, tar);
    glow(x, deck + 3.5, z, 0.6, 0.7, 0.6);
  }
  // Without this the shared renderer gives the wet planks a sand-coloured sheen.
  reflectOvercast(batch(new THREE.BoxGeometry(), slabs));
  const lamps = batch(new THREE.BoxGeometry(), lights, scene, true);
  lamps.material.toneMapped = false;
  addLampHalos(scene, lights);

  // A runner lies alongside the pier, ready to go.
  const skiff = createBoat("skiff");
  reflectOvercast(skiff.group);
  skiff.group.position.set(cx + pier.x - 9, 1.4, cz + pier.z + 8);
  skiff.group.rotation.y = 0.12;
  scene.add(skiff.group);

  function onDeck(x, z) {
    const u = x - cx,
      v = z - cz;
    return inside(u - yard.x, v - yard.z, yard.w, yard.d) || inside(u - pier.x, v - pier.z, pier.w, pier.d);
  }
  function ground(x, z) {
    if (!onDeck(x, z)) return -Infinity;
    const u = x - cx,
      v = z - cz;
    let h = deck;
    for (const b of solids) if (inside(u - b.x, v - b.z, b.w, b.d)) h = Math.max(h, b.top);
    return h;
  }
  return {
    deck,
    ground,
    onDeck,
    // Inside the ring of cliffs, at any height a thopter flies.
    within: (x, z) => hypot(x - cx, z - cz) < hideout.ring,
    start: new THREE.Vector3(cx + 4, deck + 2.3, cz - 96),
    pad: new THREE.Vector3(cx + pad.x, deck, cz + pad.z),
    // Where a boat casts off: clear of the pier head, bow to the gap.
    berth: new THREE.Vector3(cx + pier.x, 2, cz + pier.z + pier.d / 2 + 16),
    seaward: PI,
  };
}
