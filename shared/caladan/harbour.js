// The terrace, roofs, walls and steps use the same heights for character,
// aircraft and projectile collisions, even on a server without a scene.
import { Vector3 } from "three";

const { hypot, abs } = Math;
export const radius = 59, scale = 3.5;
export const inside = (x, z, w, d) => abs(x) <= w / 2 && abs(z) <= d / 2;

export function harbourLayout(keep, { apron, berth }) {
  const deck = keep.h + 9;
  const pad = new Vector3(keep.x + berth, deck + scale * 1.58, keep.z + apron);
  const arrival = new Vector3(keep.x - 6, deck + 2.3, pad.z + 22);
  const orientation = Math.PI * 0.53;
  const solids = [], spires = [], stairs = [];
  function block(x, z, w, d, top) {
    solids.push({ x, z, w, d, top: deck + top });
  }
  function spire(x, z, w, h) {
    const cap = w * 0.78;
    spires.push({ x, z, w, h, cap });
    block(x, z, w + 1.5, w + 1.5, h + cap);
  }
  block(-4, -30, 102, 53, 62);
  spire(-18, -37, 41, 109);
  spire(16, -45, 26, 94);
  spire(-52, -35, 24, 77);
  spire(46, -29, 25, 71);
  for (const s of [-1, 1]) {
    spire(28 * s, -1, 24, s === 1 ? 62 : 55);
    spire(s * 74, -49, 23, s === 1 ? 58 : 52);
    spire(s * 77, 8, 17, 42);
    spire(s * 79, 56, 22, 35);
    spire(s * 21, 60, 17, 38);
    block(s * 80, 0, 9, 119, 20);
    block(s * 49, 61, 49, 10, 20);
    for (let i = 0; i < 6; i++) block(12 * s, 8 + i * 9, 2.4, 2.4, 2.4);
    block(s * 10.5, 62, 2.6, 9.4, 19);
    block(10 * s, 90, 1, 35, 1.7);
  }
  block(0, -2, 28, 6.4, 34);
  for (let i = 0; i < 9; i++) {
    const width = 22 - i * 0.52, z = 10 - i * 1.22, top = (i + 1) * 0.44;
    stairs.push({ width, z, top });
    block(0, z, width, 1.25, top);
  }
  block(0, -63, 148, 9, 38);
  const tower = { x: -31, z: apron - 27 };
  block(tower.x, tower.z, 13, 13, 41);
  const sheds = [apron, apron + 19], silos = [-30, -23, -16];
  for (const z of sheds) block(-40, z, 19, 17, 13);
  for (const x of silos) block(x, apron + 37, 6, 6, 8);

  function onApron(x, z, padding = 0) {
    return hypot(x - keep.x, z - pad.z) <= radius + padding;
  }
  function ground(x, z, y) {
    const u = x - keep.x, v = z - keep.z;
    if (abs(u) > 96 || v < -76 || v > apron + radius) return -Infinity;
    let h = -Infinity;
    if (inside(u, v, 185, 146) || inside(u, v - 94, 22, 48) || onApron(x, z)) h = deck;
    if (abs(u) < 14 && abs(v - 62) < 5 && y > deck + 19) h = deck + 25.5;
    for (const b of solids) {
      if (inside(u - b.x, v - b.z, b.w, b.d)) h = Math.max(h, b.top);
    }
    return h;
  }
  return { apron, berth, deck, pad, arrival, orientation, onApron, ground, spires, stairs, tower, sheds, silos };
}
