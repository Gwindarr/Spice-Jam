// The ribs define the wing plan. Skin and rigging share their moving endpoints.
import * as THREE from "three";
import { CONFIG } from "./config.js";
import { MAX_RIDGE_LIFT } from "./ridge-lift.js";
import { mulberry32 } from "./seed.js";

// Span, leading edge, trailing edge, height above the keel.
// Each leading-edge section and each quarter-rib fits in the back roll.
const ribs = [
  [0,     2.75, -2.35,  0.18],
  [1.6,   1.9,  -1.4,   0.36],
  [3.26,  0.95, -1.65,  0.14],
  [4.92, -0.15, -2.05, -0.28],
  [6.4,  -1.6,  -2.65, -0.42],
];
const panels = ribs.length - 1;
const halfSpan = ribs[panels][0];
const rollHeight = 2.04;
const subdivisions = 8;
const columns = panels * subdivisions;
const rows = 16;
const { lerp } = THREE.MathUtils;

function sailcloth(seed) {
  const random = mulberry32(seed);
  const canvas = document.createElement("canvas");
  const w = canvas.width = 128 * panels;
  const h = canvas.height = 512;
  const ctx = canvas.getContext("2d");
  for (let i = 0; i < panels; i++) {
    const x = i * 128;
    ctx.fillStyle = ["#b99b70", "#c9ac7e", "#cfb589", "#a58b67"][i];
    ctx.fillRect(x, 0, 128, h);
    const shade = ctx.createLinearGradient(x, 0, x + 128, 0);
    shade.addColorStop(0, "#311d0ec0");
    shade.addColorStop(0.17, "#59351526");
    shade.addColorStop(0.48, "#fff4d124");
    shade.addColorStop(0.86, "#58391b22");
    shade.addColorStop(1, "#321d0b91");
    ctx.fillStyle = shade;
    ctx.fillRect(x, 0, 128, h);
    // Stitched reinforcing tape and the occasional hand-sewn repair.
    ctx.fillStyle = "#624627";
    ctx.fillRect(x, 0, 6, h);
    ctx.fillRect(x + 122, 0, 6, h);
    ctx.strokeStyle = "#f6dba698";
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(x + 8, 14, 112, h - 32);
    if (random() < 0.55) {
      ctx.save();
      ctx.translate(x + 27 + random() * 22, 130 + random() * 280);
      ctx.rotate(random() * 0.6 - 0.3);
      ctx.fillStyle = "#81603dc4";
      ctx.fillRect(0, 0, 54, 49);
      ctx.strokeRect(3, 3, 48, 43);
      ctx.restore();
    }
  }
  ctx.fillStyle = "#54412b";
  ctx.fillRect(0, 0, w, 12);
  ctx.fillRect(0, h - 17, w, 17);
  // Wind streaks, worn spots and ground-in dust, independent of the world RNG.
  for (let i = 0; i < 2400; i++) {
    const x = random() * w, y = random() * h;
    ctx.fillStyle = random() > 0.5 ? "#fff5cd20" : "#472c1318";
    ctx.fillRect(x, y, random() * 3, random() * 65);
  }
  for (let i = 0; i < 520; i++) {
    const x = random() * w, y = random() * h;
    const spot = ctx.createRadialGradient(x, y, 0, x, y, 3 + random() * 50);
    spot.addColorStop(0, random() > 0.5 ? "#ffefc33b" : "#3c281439");
    spot.addColorStop(1, "transparent");
    ctx.fillStyle = spot;
    ctx.fillRect(x - 54, y - 54, 108, 108);
  }
  const pixels = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const grain = 48 * (random() - 0.5) + (i % 12 ? -3 : 6);
    for (let k = 0; k < 3; k++) pixels.data[i + k] += grain;
  }
  ctx.putImageData(pixels, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function shapeSail(geometry, t, open, pressure) {
  const { position } = geometry.attributes;
  for (let i = 0; i <= columns; i++) {
    const panel = Math.min(panels - 1, Math.floor(i / subdivisions));
    const a = ribs[panel], b = ribs[panel + 1];
    const s = i / subdivisions - panel;
    const x = lerp(a[0], b[0], s);
    const fore = lerp(a[1], b[1], s);
    const aft = lerp(a[2], b[2], s);
    const u = x / halfSpan;
    const flex = (0.06 * Math.sin(3.6 * t - 4 * u) + 0.46 * pressure) * u * u;
    const tension = Math.sin(Math.PI * s);
    const ripple = 0.05 * Math.sin(17 * t - 4 * x) + pressure * 0.04 * Math.sin(25 * t - 6 * x);
    for (let j = 0; j <= rows; j++) {
      const v = j / rows;
      const camber = (0.075 * (fore - aft) + (0.08 + 0.06 * pressure) * tension) * Math.sin(v * Math.PI);
      const flutter = tension * v ** 4 * ripple;
      const y = lerp(a[3], b[3], s) + camber + flex + flutter - 0.28 * v;
      position.setXYZ(j * (columns + 1) + i, lerp(u, x, open), y * open, lerp(fore, aft, v) * open);
    }
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
}

// A shoulder-width roll of sailcloth with the collapsed spars bound to it.
function createRoll(figure) {
  const roll = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(1, 1, 1, 12), new THREE.MeshStandardMaterial({ roughness: 0.92 }), 16
  );
  roll.name = "Packed glider";
  roll.position.set(0, rollHeight, -1.04);
  roll.count = 0;
  const part = new THREE.Object3D();
  part.rotation.z = Math.PI / 2;
  function bind(x, y, z, width, radius, color) {
    part.position.set(x, y, z);
    part.scale.set(radius, width, radius);
    part.updateMatrix();
    roll.setMatrixAt(roll.count, part.matrix);
    roll.setColorAt(roll.count++, new THREE.Color(color));
  }
  bind(0, 0, 0, 1.94, 0.3, 0xbfa172);
  bind(0, 0, 0, 1.16, 0.31, 0xcab082);
  bind(0, 0.24, -0.18, 2.14, 0.064, 0x463224);
  bind(0, 0.16, -0.26, 2.08, 0.057, 0x61472e);
  for (const side of [-1, 1]) {
    bind(side * 0.98, 0, 0, 0.04, 0.25, 0x805f3c);
    bind(side * 1.01, 0, 0, 0.04, 0.16, 0xb4976b);
    bind(side * 1.04, 0, 0, 0.04, 0.08, 0x423425);
    bind(side * 0.61, 0, 0, 0.15, 0.36, 0x493220);
    bind(side * 0.61, 0, 0, 0.038, 0.368, 0xb3935c);
    bind(side * 0.95, 0.24, -0.18, 0.11, 0.075, 0xb69260);
  }
  // The straps stay on the pilot, connecting the roll to the shoulder loops.
  const straps = new THREE.InstancedMesh(new THREE.BoxGeometry(), roll.material, 8);
  straps.count = 0;
  function strap(x, y, z, width, length, angle, color) {
    part.position.set(x, y, z);
    part.rotation.set(angle, 0, 0);
    part.scale.set(width, length, 0.075);
    part.updateMatrix();
    straps.setMatrixAt(straps.count, part.matrix);
    straps.setColorAt(straps.count++, new THREE.Color(color));
  }
  for (const side of [-1, 1]) {
    const x = side * 0.61;
    strap(x, 3.39, -0.5, 0.14, 0.49, 0.63, 0x493220);
    strap(x, 2.61, -0.73, 0.14, 1.22, 0.18, 0x493220);
    strap(x, 2.87, -0.72, 0.19, 0.12, 0.18, 0xb3935c);
    strap(x, 1.88, -0.73, 0.14, 0.42, -0.65, 0x493220);
  }
  figure.add(roll, straps);
  return roll;
}

function createWing(figure, roll) {
  const rig = new THREE.Group();
  rig.name = "Fabric glider";
  figure.add(rig);
  const wing = new THREE.Group();
  rig.add(wing);
  const geometry = new THREE.PlaneGeometry(1, 1, columns, rows);
  geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 8);

  // One draw for the entire frame, bindings and suspension lines.
  const iron = new THREE.Color(0x382c21);
  const wrap = new THREE.Color(0xb69260);
  const frameMaterial = new THREE.MeshStandardMaterial({ roughness: 0.66, metalness: 0.26 });
  const frame = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 7), frameMaterial, 96);
  frame.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  frame.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 5, 0), 10);
  rig.add(frame);
  const up = new THREE.Vector3(0, 1, 0);
  const axis = new THREE.Vector3();
  const pole = new THREE.Object3D();
  function spar(a, b, radius, color = iron) {
    axis.subVectors(b, a);
    pole.position.lerpVectors(a, b, 0.5);
    pole.scale.set(radius, axis.length(), radius);
    pole.quaternion.setFromUnitVectors(up, axis.normalize());
    pole.updateMatrix();
    frame.setMatrixAt(frame.count, pole.matrix);
    // Spar order and bindings stay fixed as the frame flexes.
    if (!frame.userData.colored) frame.setColorAt(frame.count, color);
    frame.count++;
  }

  const a = new THREE.Vector3(), b = new THREE.Vector3(), joint = new THREE.Vector3();
  const ends = [];
  const { leftArmPivot, rightArmPivot, legs } = figure.userData;
  const restingArmZ = leftArmPivot.rotation.z;
  for (const side of [-1, 1]) {
    const sail = new THREE.MeshStandardMaterial({
      map: sailcloth(57 + side), side: THREE.DoubleSide, roughness: 0.97,
    });
    const half = new THREE.Mesh(geometry, sail);
    half.scale.x = side;
    half.castShadow = CONFIG.shadowEnabled;
    wing.add(half);
    const arm = side === 1 ? leftArmPivot : rightArmPivot;
    const hand = side === 1 ? new THREE.Vector3(0, -2.12, 0) : new THREE.Vector3(-0.9, -1.08, 0.46);
    const harness = new THREE.Vector3(side * 0.55, 3.65, -0.42);
    const grip = new THREE.Vector3();
    function attach(point, rib, row, height = 0) {
      point.fromBufferAttribute(geometry.attributes.position, row * (columns + 1) + rib * subdivisions);
      point.x *= side;
      point.y += height;
      return point.applyMatrix4(wing.matrix);
    }
    ends.push(() => {
      for (let rib = side === 1 ? 1 : 0; rib <= panels; rib++) {
        const radius = rib === 0 ? 0.08 : 0.046;
        attach(a, rib, 0, radius);
        if (rib > 0) spar(a, attach(b, rib - 1, 0, radius), 0.066);
        for (let row = 4; row <= rows; row += 4) {
          attach(b, rib, row, radius);
          spar(a, b, radius);
          // Bound sleeves at the joints of the folding ribs.
          joint.lerpVectors(a, b, row === 4 ? 0.32 : 0.13);
          spar(a, joint, radius * 1.45, wrap);
          a.copy(b);
        }
      }
      grip.copy(hand).applyQuaternion(arm.quaternion).add(arm.position);
      spar(harness, attach(a, 0, 5), 0.045);
      spar(grip, attach(a, panels - 1, rows), 0.022);
      spar(harness, attach(a, panels, 0), 0.024);
      spar(grip, attach(a, 2, 1), 0.03);
    });
  }
  let open = 0;
  return (flight, dt) => {
    open = flight.active ? flight.spread : Math.max(0, open - 4 * dt);
    // Pull the bundle up behind the hood before spreading the panels.
    const raise = THREE.MathUtils.smoothstep(open, 0, 0.52);
    const spread = THREE.MathUtils.smoothstep(open, 0.2, 1);
    roll.position.y = lerp(rollHeight, 6.5, raise);
    roll.scale.y = roll.scale.z = 1 - THREE.MathUtils.smoothstep(open, 0.2, 0.42);
    roll.visible = roll.scale.y > 0;
    rig.visible = spread > 0;
    leftArmPivot.rotation.z = lerp(restingArmZ, 0.28, open);
    if (!rig.visible) return;
    const bank = flight.bank * open;
    if (flight.active) {
      leftArmPivot.rotation.x = lerp(leftArmPivot.rotation.x, -2.45 - bank * 0.32, open);
      rightArmPivot.rotation.set(-2.04 + bank * 0.32, 0, 0);
      legs[0].rotation.x = (0.46 + bank * 0.24) * open;
      legs[1].rotation.x = (0.58 - bank * 0.24) * open;
    }
    // The loaded wing bows up at the tips and pitches slightly nose-up.
    const pressure = flight.ridgeLift / MAX_RIDGE_LIFT;
    wing.position.set(0, roll.position.y + 0.15 * pressure, roll.position.z + spread);
    wing.rotation.set((0.03 + 0.55 * flight.pitch - 0.055 * pressure) * open, 0, bank, "ZXY");
    wing.updateMatrix();
    shapeSail(geometry, flight.age, spread, pressure);
    frame.count = 0;
    for (const pose of ends) pose();
    frame.userData.colored = true;
    frame.instanceMatrix.needsUpdate = true;
  };
}

let roll, updateWing;
export function applyGliderPose(figure, flight, dt) {
  if (!flight.enabled) return;
  roll ??= createRoll(figure);
  if (!updateWing && flight.active) updateWing = createWing(figure, roll);
  updateWing?.(flight, dt);
}
