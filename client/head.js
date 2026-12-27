// Head for the player figure: a draped hood open at the face, a stillsuit mask with filters,
// and the glowing eyes. Rendering only.
import * as THREE from "three";

const NECK_Y = 3.62;             // the head turns about here
const { clamp, lerp, smoothstep } = THREE.MathUtils;

// Hood outline from hem to crown: [height above the neck, radius across, radius front to back, shift back].
const HOOD = [
  [-0.2, 0.62, 0.56, 0.02], [-0.1, 0.52, 0.49, 0.03], [0.02, 0.455, 0.46, 0.04], [0.16, 0.44, 0.47, 0.05], [0.32, 0.455, 0.495, 0.06],
  [0.48, 0.45, 0.5, 0.07], [0.62, 0.41, 0.465, 0.08], [0.74, 0.335, 0.39, 0.09], [0.83, 0.225, 0.275, 0.11], [0.885, 0.1, 0.13, 0.13], [0.9, 0.003, 0.003, 0.14],
];
const FACE = { low: -0.02, high: 0.72, angle: 0.92 }; // the opening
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
  const brow = edge * (0.05 + (0.11 * smoothstep(y, 0.1, 0.62))) * (1 - smoothstep(y, 0.72, 0.88)) * smoothstep(y, -0.08, 0.05);
  const fold = Math.sin(around * 9) * 0.012 * (1 - smoothstep(y, -0.05, 0.25));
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
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true), 90, 0.03, 7, true);
}

export function createHead({ makeMesh, skin, cloth, suit, trim, eyes, lamp }) {
  const head = new THREE.Group();
  head.position.y = NECK_Y;
  const add = (geometry, material, x = 0, y = 0, z = 0) => {
    const mesh = makeMesh(geometry, material);
    mesh.position.set(x, y, z);
    head.add(mesh);
    return mesh;
  };
  add(hoodGeometry(), cloth);
  add(hemGeometry(), trim);

  const smooth = (source) => { const material = source.clone(); material.flatShading = false; return material; };
  const mask = smooth(trim);
  // Wrapped skull, with bare skin only across the eyes.
  add(new THREE.SphereGeometry(1, 22, 18), suit, 0, 0.36, 0).scale.set(0.32, 0.4, 0.345);
  add(new THREE.SphereGeometry(1, 22, 6, 0, Math.PI * 2, Math.PI * 0.39, Math.PI * 0.15), smooth(skin), 0, 0.36, 0.008).scale.set(0.324, 0.404, 0.349);

  for (const side of [-1, 1]) {
    const eye = add(new THREE.SphereGeometry(0.062, 14, 10), eyes, side * 0.118, 0.402, 0.322);
    eye.scale.set(1.12, 0.52, 0.5);
    eye.rotation.set(0, side * 0.32, side * 0.12);
    const brow = add(new THREE.CapsuleGeometry(0.024, 0.13, 4, 8), suit, side * 0.12, 0.462, 0.322);
    brow.rotation.set(0, side * 0.32, (Math.PI / 2) + (side * 0.16));
  }

  // Mask over the nose and mouth.
  add(new THREE.SphereGeometry(1, 20, 14), mask, 0, 0.19, 0.2).scale.set(0.225, 0.175, 0.205);
  const nose = add(new THREE.CapsuleGeometry(0.05, 0.13, 5, 10), mask, 0, 0.325, 0.345);
  nose.rotation.x = -0.28;
  add(new THREE.BoxGeometry(0.11, 0.018, 0.02), lamp, 0, 0.21, 0.402);
  for (let i = 0; i < 3; i += 1) add(new THREE.BoxGeometry(0.12 - (i * 0.018), 0.014, 0.03), suit, 0, 0.165 - (i * 0.032), 0.392 - (i * 0.012));
  for (const side of [-1, 1]) {
    const filter = new THREE.Group();
    const can = makeMesh(new THREE.CylinderGeometry(0.075, 0.085, 0.1, 16), mask);
    const cap = makeMesh(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 16), suit);
    cap.position.y = 0.055;
    filter.add(can, cap);
    filter.position.set(side * 0.19, 0.13, 0.3);
    filter.rotation.set(1.15, 0, side * -0.75, "YXZ");
    head.add(filter);
  }
  return head;
}

const look = new THREE.Vector3();
// Turns the head toward what the figure is aiming at, as far as a neck goes.
export function poseHead(head, { hasAim, aim, rig }) {
  if (!hasAim) return;
  look.copy(aim);
  rig.worldToLocal(look);
  look.y -= NECK_Y + 0.4;
  const yaw = Math.atan2(look.x, look.z);
  const facing = 1 - smoothstep(Math.abs(yaw), Math.PI * 0.5, Math.PI * 0.8);
  head.rotation.y = clamp(yaw, -0.95, 0.95) * facing;
  head.rotation.x = clamp(-Math.atan2(look.y, Math.hypot(look.x, look.z)), -0.4, 0.4) * facing;
  head.rotation.order = "YXZ";
}
