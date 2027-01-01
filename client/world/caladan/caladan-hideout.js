import * as THREE from "three";
import { addLampHalos } from "./caladan-spray.js";
import { reflectOvercast } from "./caladan-wet.js";
import { createBoat } from "./caladan-boats.js";
import { hideout } from "../../../shared/caladan/cove.js";

const { sin, cos, PI } = Math;
const TAU = PI * 2;

const timber = 0x211c18,
  plank = 0x2b2520,
  tar = 0x141618,
  canvas = 0x30352f,
  crate = 0x3a3024,
  amber = 0xff9436;

export function buildHideout(scene, batch, layout) {
  const { x: cx, z: cz, deck } = hideout;
  const slabs = [],
    lights = [];
  const box = (x, y, z, w, h, d, c, yaw = 0) => slabs.push([cx + x, y, cz + z, w, h, d, c, yaw]);
  const glow = (x, y, z, w, h, d) => lights.push([cx + x, y, cz + z, w, h, d, amber]);
  const { yard, pier, helipad: pad, landing, mooring } = layout;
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
  }
  layout.sheds.forEach((args, i) => shed(...args, i === 0 ? tar : canvas));
  for (const [x, z, n] of layout.crates) {
    for (let j = 0; j < n; j++) box(x + j * 0.3, deck + 1.1 + j * 2.2, z, 2.4 - j * 0.2, 2.2, 2.4 - j * 0.2, crate, j * 0.4);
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
  // The skiff is moored parallel to a low landing with its aft deck clear.
  const skiff = createBoat("skiff");
  skiff.setCargo(false);
  skiff.group.position.copy(mooring);
  scene.add(skiff.group);

  for (const { x, z, w, d, top } of layout.stairs) box(x, top - 0.22, z, w, 0.44, d, plank);
  const { x, z, depth } = landing;
  for (const { mid, top } of layout.supports)
    for (const side of [-1, 1]) box(mid, (top - 10) / 2, z + side * 2.4, 0.45, top + 10, 0.45, tar);
  for (const side of [-1, 1]) {
    const edge = z + side * depth / 2;
    for (const dx of [-2.4, 2.4]) {
      box(x + dx, -2, edge, 0.3, 13, 0.3, tar);
      glow(x + dx, 4.7, edge, 0.42, 0.5, 0.42);
    }
  }
  // Without this the shared renderer gives the wet planks a sand-coloured sheen.
  reflectOvercast(batch(new THREE.BoxGeometry(), slabs));
  const lamps = batch(new THREE.BoxGeometry(), lights, scene, true);
  lamps.material.toneMapped = false;
  addLampHalos(scene, lights);

  return layout;
}
