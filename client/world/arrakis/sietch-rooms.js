// The rooms beyond the hall: a lookout with a wind trap, quarters and a water cache.
// Everything is laid out in the sietch's own frame (x across the cliff, z out to the pass)
// with the shapes sietch.js already merges into one mesh and one collider.
import * as THREE from "three";
import { CACHE, CELLS, LOOKOUT, cacheStairY, lookoutStairY } from "./sietch-site.js";

export function addSietchRooms({ box, drum, lamp, arch, shape, solid, colors }) {
  const { stone, sand, umber, iron, brass, indigo, coal, rust } = colors;
  const extras = [];
  const T = 0.8; // wall thickness

  // A wall along x ("x") or along z ("z") at a fixed position, from a to b, with doorways.
  // Each opening is [centre, width, height]; the rest of the wall closes over it.
  function wall(run, at, a, b, y, h, openings = [], color = stone) {
    const piece = (from, to, y0, y1) => {
      if (to - from < 0.05 || y1 - y0 < 0.05) return;
      const mid = (from + to) / 2, len = to - from;
      if (run === "x") box(mid, (y0 + y1) / 2, at, len, y1 - y0, T, color, true);
      else box(at, (y0 + y1) / 2, mid, T, y1 - y0, len, color, true);
    };
    let from = a;
    for (const [centre, width, height] of [...openings].sort((p, q) => p[0] - q[0])) {
      piece(from, centre - width / 2, y, y + h);
      piece(centre - width / 2, centre + width / 2, y + height, y + h);
      from = centre + width / 2;
    }
    piece(from, b, y, y + h);
  }
  const floor = (x0, x1, z0, z1, y, color = stone) =>
    box((x0 + x1) / 2, y - 0.21, (z0 + z1) / 2, x1 - x0, 0.42, z1 - z0, color);
  const roof = (x0, x1, z0, z1, y) =>
    box((x0 + x1) / 2, y + 0.7, (z0 + z1) / 2, x1 - x0 + 2 * T, 1.4, z1 - z0 + 2 * T, umber, true);

  // A box sheared to follow a stair: its height at each point follows rise(x, z).
  function sloped(x, y, z, w, h, d, rise, color, block = false) {
    const g = new THREE.BoxGeometry(w, h, d, Math.max(1, Math.round(w / 2)), 1, Math.max(1, Math.round(d / 2)));
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + rise(p.getX(i) + x, p.getZ(i) + z));
    g.computeVertexNormals();
    const piece = shape(g, color, x, y, z);
    if (block) solid.push(piece);
  }
  function jar(x, y, z, r) {
    const profile = [[0, 0], [0.68, 0], [0.94, 0.42], [1, 1.03], [0.86, 1.61],
      [0.45, 1.98], [0.45, 2.28], [0.56, 2.31], [0.56, 2.48], [0.36, 2.48], [0.36, 2.31]];
    const points = profile.map(([u, v]) => new THREE.Vector2(u * r, v * r));
    solid.push(shape(new THREE.LatheGeometry(points, 14), 0xb86d41, x, y, z));
    drum(x, y + 2.4 * r, z, 0.4 * r, 0.22 * r, iron);
    drum(x, y + 1.52 * r, z, 0.93 * r, 0.14 * r, indigo);
  }
  function bed(x, y, z, alongX) {
    const [w, d] = alongX ? [6.4, 3] : [3, 6.4];
    box(x, y + 0.5, z, w, 1, d, umber, true);
    box(x, y + 1.14, z, w - 0.3, 0.3, d - 0.3, indigo);
    const roll = new THREE.CylinderGeometry(0.4, 0.4, 2.4, 10);
    if (alongX) roll.rotateX(Math.PI / 2); else roll.rotateZ(Math.PI / 2);
    shape(roll, sand, x + (alongX ? -2.5 : 0), y + 1.62, z + (alongX ? 0 : -2.5));
  }

  // ---- Lookout wing: a landing off the hall, a stair, and the room over the pass ----
  const L = LOOKOUT;
  floor(-18, -12.5, -33, -29, 0);
  roof(-18, -12.5, -33, -29, 6);
  wall("z", -18.4, -33.4, -29, 0, 6);
  wall("x", -33.4, -18.8, -12.5, 0, 6);
  lamp(-17.4, 3.6, -32.2);
  // The wind trap: a shaft through the rock ends in a grille, and its catch drips into a dew basin.
  solid.push(drum(-17.2, 0.55, -32.4, 0.62, 1.1, umber, false, 1.25));
  drum(-17.2, 1.08, -32.4, 0.6, 0.06, 0x16404c);
  box(-17.2, 5.85, -32.4, 1.5, 0.3, 1.5, coal);
  for (let i = -2; i <= 2; i++) box(-17.2 + i * 0.3, 5.62, -32.4, 0.08, 0.2, 1.4, brass);
  box(-17.2, 3.4, -32.4, 0.09, 4.6, 0.09, brass);

  const stairRise = (x, z) => lookoutStairY(z);
  sloped(-16, -0.21, -19, 4, 0.42, 20, stairRise, stone);
  sloped(-16, 7.2, -19, 4.8, 1.2, 20, stairRise, umber, true);
  sloped(-18.4, 3.3, -19, T, 7.4, 20, stairRise, stone, true);
  sloped(-13.25, 3.3, -19, 1.5, 7.4, 20, stairRise, stone, true);
  for (let k = 0; k < 30; k++) {
    const z = -29 + (k + 0.5) * 20 / 30;
    box(-16, lookoutStairY(z) - 0.2, z, 3.9, 0.5, 0.66, k % 3 ? stone : 0x88664e);
  }
  lamp(-17.5, lookoutStairY(-19) + 4.2, -19);

  floor(L.u0, L.u1, L.v0, L.v1, L.y);
  box((L.u0 + L.u1) / 2, L.y - 3, (L.v0 + L.v1) / 2, L.u1 - L.u0, 5.2, L.v1 - L.v0, umber);
  roof(L.u0, L.u1, L.v0, L.v1, L.y + 5.5);
  wall("z", L.u0 - T / 2, L.v0 - T, L.v1 + T, L.y, 5.5);
  wall("z", L.u1 + T / 2, L.v0 - T, L.v1 + T, L.y, 5.5);
  wall("x", L.v0 - T / 2, L.u0, L.u1, L.y, 5.5, [[-16, 4, 5.5]]);
  // The front wall leaves one long slit at eye height.
  const [slit0, slit1] = L.slit;
  wall("x", L.v1 + T / 2, L.u0, L.u1, L.y, slit0 - L.y, [], umber);
  wall("x", L.v1 + T / 2, L.u0, L.u1, slit1, L.y + 5.5 - slit1, [], umber);
  for (const x of [L.u0 + 0.9, L.u1 - 0.9]) box(x, (slit0 + slit1) / 2, L.v1 + T / 2, 1.8, slit1 - slit0, T, umber, true);
  box(-20.5, L.y + 0.45, L.v1 - 0.8, 5, 0.9, 1.2, umber, true); // a bench under the slit
  box(-20.5, L.y + 0.97, L.v1 - 0.8, 4.8, 0.14, 1.1, indigo);
  // A glass on a stand, pointed down the pass.
  drum(-15.2, L.y + 0.75, L.v1 - 1.3, 0.1, 1.5, iron);
  const glass = new THREE.CylinderGeometry(0.11, 0.16, 1.5, 10).rotateX(Math.PI / 2 - 0.12);
  shape(glass, brass, -15.2, L.y + 1.6, L.v1 - 1.2);
  jar(-22.8, L.y, L.v0 + 1.2, 0.6);
  lamp(-23.2, L.y + 3.6, L.v0 + 3.6);
  // The door from the hall, cut through its left wall.
  arch(-11.9, 0, -31, 3.4, 6.2, 0.4, 1.3, umber);

  // ---- Quarters: a passage from the gallery, a spine and four cells ----
  const H = 6;
  floor(40.5, 70, -28, -24, 0);
  roof(40.5, 70, -28, -24, H);
  const doorways = CELLS.filter(c => c[2] === -24).map(c => [(c[0] + c[1]) / 2, 3.2, H]);
  wall("x", -24 + T / 2, 40.5, 70, 0, H, doorways);
  wall("x", -28 - T / 2, 40.5, 70, 0, H, doorways);
  box(55, 0.05, -26, 29, 0.06, 1.6, rust);
  for (const x of [46.5, 58]) lamp(x, 4.2, -27.5);
  CELLS.forEach(([x0, x1, z0, z1], i) => {
    const north = z0 === -24, far = north ? z1 : z0, mid = (x0 + x1) / 2;
    floor(x0, x1, z0, z1, 0, i % 2 ? stone : 0x7d6652);
    roof(x0, x1, z0, z1, H);
    wall("z", x0 - T / 2, z0, z1, 0, H);
    wall("z", x1 + T / 2, z0, z1, 0, H);
    wall("x", far + (north ? T / 2 : -T / 2), x0 - T, x1 + T, 0, H);
    const inward = north ? -1 : 1;
    bed(mid, 0, far + inward * 1.9, true);
    jar(x0 + 1, 0, far + inward * 4.6, 0.55);
    // A hanging over the bed and a low table with a lamp beside it.
    box(mid, 3.6, far + inward * 0.12, 5.4, 3.4, 0.08, i % 2 ? rust : indigo);
    box(mid, 5.36, far + inward * 0.14, 5.7, 0.12, 0.12, brass);
    box(x1 - 1.3, 0.45, far + inward * 5.2, 1.6, 0.9, 1.6, umber, true);
    lamp(x1 - 1.3, 1.6, far + inward * 5.2);
    if (i === 3) { // a workbench with tools laid out
      box(x0 + 1.1, 0.75, far + inward * 5.8, 1.6, 1.5, 3.6, umber, true);
      for (let k = 0; k < 4; k++) box(x0 + 1.1, 1.55, far + inward * (4.6 + k * 0.7), 1.1, 0.08, 0.16, k % 2 ? brass : iron);
    }
  });

  // ---- Water cache: a second stair down to a still basin ----
  const C = CACHE;
  const cacheRise = (x) => cacheStairY(x);
  sloped(82, -0.21, -26, 24, 0.42, 4, cacheRise, stone);
  sloped(82, 6.9, -26, 24, 1.2, 4 + 2 * T, cacheRise, umber, true);
  for (const z of [-24 + T / 2, -28 - T / 2]) sloped(82, 3.1, z, 24, 7.2, T, cacheRise, stone, true);
  for (let k = 0; k < 36; k++) {
    const x = 70 + (k + 0.5) * 24 / 36;
    box(x, cacheStairY(x) - 0.2, -26, 0.66, 0.5, 3.9, k % 3 ? stone : 0x88664e);
  }
  for (const x of [76, 88]) lamp(x, cacheStairY(x) + 4.2, -27.5);

  const [p0, p1, q0, q1] = C.pool;
  const top = C.y + 12;
  floor(C.u0, p0, C.v0, C.v1, C.y);
  floor(p1, C.u1, C.v0, C.v1, C.y);
  floor(p0, p1, C.v0, q0, C.y);
  floor(p0, p1, q1, C.v1, C.y);
  floor(p0, p1, q0, q1, C.y - C.depth, coal);
  // A raised lip round the basin, in paler stone.
  for (const [x, z, w, d] of [[(p0 + p1) / 2, q0, p1 - p0, 0.5], [(p0 + p1) / 2, q1, p1 - p0, 0.5],
    [p0, (q0 + q1) / 2, 0.5, q1 - q0], [p1, (q0 + q1) / 2, 0.5, q1 - q0]]) box(x, C.y - 0.02, z, w, 0.2, d, sand);
  roof(C.u0, C.u1, C.v0, C.v1, top);
  wall("z", C.u0 - T / 2, C.v0 - T, C.v1 + T, C.y, 12, [[-26, 4, 6.4]]);
  wall("z", C.u1 + T / 2, C.v0 - T, C.v1 + T, C.y, 12);
  wall("x", C.v0 - T / 2, C.u0, C.u1, C.y, 12);
  wall("x", C.v1 + T / 2, C.u0, C.u1, C.y, 12);
  // Four pillars hold the roof at the corners of the basin.
  for (const x of [p0 - 1.2, p1 + 1.2]) {
    for (const z of [q0 - 1.2, q1 + 1.2]) {
      solid.push(drum(x, C.y + 6, z, 0.95, 12, umber, false, 0.8));
      drum(x, C.y + 0.4, z, 1.3, 0.8, stone);
      drum(x, top - 0.4, z, 1.3, 0.8, stone);
      lamp(x + (x < 100 ? 1.25 : -1.25), C.y + 3.4, z);
    }
  }
  // Catchment channels run down the far wall into the basin, with brass spouts.
  for (const z of [-32, -26, -20]) {
    box(C.u1 - 0.25, C.y + 5.5, z, 0.5, 9, 0.7, sand);
    box(C.u1 - 0.28, C.y + 5.5, z, 0.3, 9, 0.36, coal);
    box((p1 + C.u1) / 2 - 0.2, C.y + 1.1, z, C.u1 - p1 - 0.2, 0.22, 0.5, sand);
    box(p1 + 0.25, C.y + 0.9, z, 0.7, 0.16, 0.3, brass);
  }
  for (let k = 0; k < 5; k++) jar(C.u0 + 1.4, C.y, C.v0 + 1.6 + k * 2.1, 0.7 + 0.12 * (k % 2));

  // Still, dark water. It is drawn after the stone so the basin floor shows through.
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(p1 - p0, q1 - q0).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x0f3a46, transparent: true, opacity: 0.86, depthWrite: false })
  );
  water.name = "Sietch water cache";
  water.position.set((p0 + p1) / 2, C.y - 0.28, (q0 + q1) / 2);
  extras.push(water);
  return extras;
}
