// Head for the player figure: a draped hood open at the face, a stillsuit mask with filters,
// and the glowing eyes. Rendering only.
import * as THREE from "three";
import { contour } from "./figure-shape.js";

export const NECK = new THREE.Vector3(0, 1.717, 0.113); // relative to waist
const { clamp, lerp, smoothstep } = THREE.MathUtils;

// Hood outline from hem to crown: [height above the neck, radius across, radius front to back, shift back].
const HOOD = [
  [-0.21, 0.35, 0.39, 0.033], [-0.1, 0.409, 0.415, 0.037], [0.02, 0.455, 0.46, 0.04], [0.16, 0.44, 0.47, 0.05], [0.32, 0.455, 0.495, 0.06],
  [0.48, 0.45, 0.5, 0.07], [0.62, 0.41, 0.465, 0.08], [0.74, 0.335, 0.39, 0.09], [0.83, 0.225, 0.275, 0.11], [0.885, 0.1, 0.13, 0.13], [0.9, 0.003, 0.003, 0.14],
];
const FACE = { low: -0.02, high: 0.645, angle: 0.87 }; // the opening
const ROWS = 34, COLUMNS = 40;

function hoodRow(y) {
  let i = 1;
  while (i < HOOD.length - 1 && y > HOOD[i][0]) i += 1;
  const t = smoothstep(y, HOOD[i - 1][0], HOOD[i][0]) * 0.35 + (clamp((y - HOOD[i - 1][0]) / (HOOD[i][0] - HOOD[i - 1][0]), 0, 1) * 0.65);
  return [1, 2, 3].map((k) => lerp(HOOD[i - 1][k], HOOD[i][k], t));
}
const openingAt = (y) => {
  const middle = (FACE.low + FACE.high) / 2, half = (FACE.high - FACE.low) / 2;
  const d = (y - middle) / half;
  return Math.abs(d) >= 1 ? 0 : FACE.angle * Math.pow(1 - (d * d), 0.42);
};
function hoodPoint(y, around, out) {
  const [wide, deep, back] = hoodRow(y);
  const edge = Math.exp(-Math.pow((around - openingAt(y)) / 0.32, 2));
  // The front edge stands proud of the face, further at the top, like a cowl.
  const brow = edge * (0.05 + (0.155 * smoothstep(y, 0.1, 0.58))) * (1 - smoothstep(y, 0.72, 0.88)) * smoothstep(y, -0.08, 0.05);
  const fold = (0.026 * Math.sin(around * 8 + y * 2) + 0.012 * Math.sin(around * 13)) * (1 - smoothstep(y, 0.02, 0.72));
  return out.set(Math.sin(around) * (wide + fold), y, (Math.cos(around) * (deep + fold)) - back + brow);
}

function hoodGeometry() {
  const positions = [], index = [], p = new THREE.Vector3();
  const low = HOOD[0][0], high = HOOD[HOOD.length - 1][0];
  for (let r = 0; r <= ROWS; r += 1) {
    const y = lerp(low, high, 1 - Math.pow(1 - (r / ROWS), 1.35));
    const from = openingAt(y);
    for (let c = 0; c <= COLUMNS; c += 1) {
      const t = (c / COLUMNS) * 2 - 1; // -1 one edge of the opening, 0 the back, 1 the other
      const around = Math.PI - (Math.abs(t) * (Math.PI - from));
      hoodPoint(y, around, p);
      positions.push(t < 0 ? -p.x : p.x, p.y, p.z);
    }
  }
  const width = COLUMNS + 1;
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLUMNS; c += 1) {
      const a = (r * width) + c;
      index.push(a, a + width, a + 1, a + 1, a + width, a + width + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function hemGeometry() {
  const points = [];
  const side = (sign, up) => {
    for (let i = 0; i <= 14; i += 1) {
      const t = (up ? i : 14 - i) / 14;
      const y = lerp(FACE.low + 0.004, FACE.high - 0.004, (1 - Math.cos(t * Math.PI)) / 2);
      const p = hoodPoint(y, openingAt(y), new THREE.Vector3());
      p.x *= sign;
      points.push(p);
    }
  };
  side(1, true);
  side(-1, false);
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true), 90, 0.023, 7, true);
}

export function createHead({ makeMesh, skin, cloth, suit, trim, eyes, lamp }) {
  const head = new THREE.Group();
  head.scale.set(0.733, 0.804, 0.804);
  const add = (geometry, material, x = 0, y = 0, z = 0) => {
    const mesh = makeMesh(geometry, material);
    mesh.position.set(x, y, z);
    head.add(mesh);
    return mesh;
  };
  add(hoodGeometry(), cloth);
  add(hemGeometry(), cloth);

  // Shape the jaw, cheekbones and brow under the hood. The nose is
  // continuous with the face, with the eyes recessed on either side.
  const face = contour([
    [-0.005, 0.1, 0.14, 0.19], [0.055, 0.19, 0.24, 0.11], [0.17, 0.26, 0.315, 0.05],
    [0.27, 0.297, 0.34, 0.033], [0.308, 0.31, 0.35, 0.025], [0.342, 0.313, 0.35, 0.025],
    [0.38, 0.308, 0.339, 0.021], [0.417, 0.303, 0.34, 0.014], [0.467, 0.31, 0.352, 0.022],
    [0.5, 0.309, 0.35, 0.025], [0.61, 0.303, 0.342, 0.015], [0.73, 0.205, 0.242], [0.79, 0, 0],
  ], (p, a) => {
    if (Math.cos(a) < 0) return;
    const x = Math.abs(p.x);
    const bridge = Math.exp(-((x / 0.048) ** 2));
    const tip = Math.exp(-(((p.y - 0.298) / 0.105) ** 2));
    p.z += 0.116 * bridge * tip;
    p.z += 0.023 * Math.exp(-(((x - 0.155) / 0.07) ** 2)) * Math.exp(-(((p.y - 0.338) / 0.041) ** 2));
  }, 64);
  // The hood shadows the forehead and temples even when shadows are off.
  const color = [];
  const positions = face.attributes.position;
  for (let i = 0; i < positions.count; i += 1) {
    const temple = smoothstep(Math.abs(positions.getX(i)), 0.13, 0.28);
    const shade = 1 - 0.47 * temple - 0.49 * smoothstep(positions.getY(i), 0.34, 0.57);
    color.push(shade, shade, shade);
  }
  face.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  skin.vertexColors = true;
  add(face, skin);
  add(contour([
    [0.51, 0.31, 0.36, 0.02], [0.54, 0.337, 0.384, 0.04], [0.592, 0.337, 0.38, 0.04],
    [0.636, 0.31, 0.33, 0.005], [0.72, 0.235, 0.193, -0.038],
  ], (p) => { p.y += p.x * 0.085; }), suit);

  for (const side of [-1, 1]) {
    const socket = add(new THREE.SphereGeometry(1, 16, 10), suit, side * 0.128, 0.404, 0.328);
    socket.scale.set(0.079, 0.027, 0.018);
    socket.rotation.set(0, side * 0.43, side * 0.1);
    const eye = add(new THREE.SphereGeometry(1, 14, 8), eyes, side * 0.128, 0.402, 0.339);
    eye.scale.set(0.06, 0.016, 0.013);
    eye.rotation.copy(socket.rotation);
    const pupil = add(new THREE.SphereGeometry(0.017, 10, 6), lamp, side * 0.128, 0.403, 0.352);
    pupil.scale.z = 0.5;
    const brow = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.061, 0.451, 0.369),
      new THREE.Vector3(side * 0.142, 0.474, 0.339),
      new THREE.Vector3(side * 0.216, 0.452, 0.268),
    ]);
    add(new THREE.TubeGeometry(brow, 10, 0.012, 6), suit);
  }

  // Cloth follows the jaw and rides up over the nose. The narrow hoses
  // lead back under the hood, leaving the eyes and upper cheeks exposed.
  add(contour([
    [-0.025, 0.11, 0.18, 0.17], [0.028, 0.2, 0.264, 0.14], [0.098, 0.26, 0.31, 0.124],
    [0.12, 0.263, 0.305, 0.109], [0.185, 0.301, 0.345, 0.098], [0.205, 0.31, 0.34, 0.08],
    [0.275, 0.328, 0.355, 0.057], [0.292, 0.325, 0.343, 0.047],
  ], (p, a) => {
    const nose = Math.max(0, Math.cos(a)) ** 14;
    const top = smoothstep(p.y, 0.1, 0.29);
    p.z += 0.112 * top * nose;
    p.y += top * (0.052 * nose + 0.07 * Math.sin(a) ** 2);
  }, 48), suit);
  for (const side of [-1, 1]) {
    const tube = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.03, 0.295, 0.461),
      new THREE.Vector3(side * 0.108, 0.214, 0.427),
      new THREE.Vector3(side * 0.218, 0.147, 0.343),
      new THREE.Vector3(side * 0.35, 0.157, 0.196),
    ]);
    add(new THREE.TubeGeometry(tube, 14, 0.016, 7), trim);
    const filter = add(new THREE.CylinderGeometry(0.042, 0.046, 0.047, 12), trim, side * 0.21, 0.15, 0.35);
    filter.rotation.set(1.45, 0, -side * 0.73, "YXZ");
  }
  return head;
}

const look = new THREE.Vector3();
// Turns the head toward what the figure is aiming at, as far as a neck goes.
export function poseHead(head, { hasAim, aim, rig, chest }) {
  head.position.copy(NECK).applyQuaternion(chest.quaternion).add(chest.position);
  if (!hasAim) {
    head.rotation.set(0, 0, 0);
    return;
  }
  look.copy(aim);
  rig.worldToLocal(look);
  look.add(rig.position).sub(head.position);
  look.y -= 0.33;
  const yaw = Math.atan2(look.x, look.z);
  const facing = 1 - smoothstep(Math.abs(yaw), Math.PI * 0.5, Math.PI * 0.8);
  head.rotation.y = clamp(yaw, -0.95, 0.95) * facing;
  head.rotation.x = clamp(-Math.atan2(look.y, Math.hypot(look.x, look.z)), -0.4, 0.4) * facing;
  head.rotation.order = "YXZ";
}
