// The ribs define the wing plan. Skin and rigging share their moving endpoints.
import * as THREE from "three";
import { CONFIG } from "./config.js";
import { MAX_RIDGE_LIFT } from "./ridge-lift.js";
import { mulberry32 } from "./seed.js";

// Span, leading edge, trailing edge, height above the keel.
const ribs = [
  [0,    5.6, -4.8,  0.35],
  [1.6,  4.6, -3.6,  0.55],
  [3.8,  3.2, -2.5,  0.8],
  [6.2,  1.7, -3.2,  0.1],
  [8.6,  0.2, -3.9, -0.6],
  [10.5, -1.9, -5.5, -1.15],
  [12,   -4.4, -6.3, -0.9],
];
const panels = ribs.length - 1;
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
    ctx.fillStyle = ["#b99b70", "#c9ac7e", "#cfb589", "#c6ab81", "#c3a67b", "#a58b67"][i];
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
    const u = x / 12;
    const flex = (0.12 * Math.sin(3.6 * t - 4 * u) + 0.38 * pressure) * u * u;
    const tension = Math.sin(Math.PI * s);
    const ripple = 0.09 * Math.sin(17 * t - 2 * x) + pressure * 0.07 * Math.sin(25 * t - 3 * x);
    for (let j = 0; j <= rows; j++) {
      const v = j / rows;
      const camber = (0.075 * (fore - aft) + (0.13 + 0.12 * pressure) * tension) * Math.sin(v * Math.PI);
      const flutter = tension * v ** 4 * ripple;
      const y = lerp(a[3], b[3], s) + camber + flex + flutter - 0.54 * v;
      position.setXYZ(j * (columns + 1) + i, x * open, y * open, lerp(fore, aft, v) * open - 3 * u * (1 - open));
    }
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
}

function createWing(figure) {
  const rig = new THREE.Group();
  rig.name = "Fabric glider";
  figure.add(rig);
  const wing = new THREE.Group();
  rig.add(wing);
  const geometry = new THREE.PlaneGeometry(1, 1, columns, rows);
  geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 15);

  // One draw for the entire frame, bindings and suspension lines.
  const iron = new THREE.Color(0x382c21);
  const wrap = new THREE.Color(0xb69260);
  const frameMaterial = new THREE.MeshStandardMaterial({ roughness: 0.66, metalness: 0.26 });
  const frame = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 7), frameMaterial, 128);
  frame.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  frame.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 7, 0), 18);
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
        const radius = rib === 0 ? 0.14 : 0.078;
        attach(a, rib, 0, radius);
        if (rib > 0) spar(a, attach(b, rib - 1, 0, radius), 0.11);
        for (let row = 4; row <= rows; row += 4) {
          attach(b, rib, row, radius);
          spar(a, b, radius);
          if (row === 4 || row === rows) {
            const end = row === 4 ? a : b;
            joint.lerpVectors(end, row === 4 ? b : a, 0.32);
            spar(end, joint, radius * 1.45, wrap);
          }
          a.copy(b);
        }
      }
      grip.copy(hand).applyQuaternion(arm.quaternion).add(arm.position);
      spar(harness, attach(a, 0, 5), 0.08);
      spar(grip, attach(a, 4, rows), 0.032);
      spar(harness, attach(a, 5, 0), 0.036);
      spar(grip, attach(a, 2, 1), 0.046);
    });
  }
  let open = 0;
  return (flight, dt) => {
    open = flight.active ? flight.spread : Math.max(0, open - 4 * dt);
    rig.visible = open > 0.005;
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
    wing.position.set(0, 3.4 + open * (5.3 + 0.24 * pressure), -1.2 + open);
    wing.rotation.set((0.03 + 0.55 * flight.pitch - 0.055 * pressure) * open, 0, bank, "ZXY");
    wing.updateMatrix();
    shapeSail(geometry, flight.age, open, pressure);
    frame.count = 0;
    for (const pose of ends) pose();
    frame.userData.colored = true;
    frame.instanceMatrix.needsUpdate = true;
  };
}

let updateWing;
export function applyGliderPose(figure, flight, dt) {
  if (!updateWing && flight.active) updateWing = createWing(figure);
  updateWing?.(flight, dt);
}
