// One mirrored sail. The membrane bows between battens and the free hem
// ripples in the slipstream. The pilot and all lines share the same rig.
import * as THREE from "three";
import { CONFIG } from "./config.js";

const panels = 7;
const columns = panels * 8;
const rows = 16;

function sailcloth() {
  const canvas = document.createElement("canvas");
  canvas.width = 896;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  const ink = "#263c3e", ochre = "#b45125", flax = "#f4cf8d";
  function stripe(x, w, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, 0, w, 512);
  }
  function polygon(color, ...points) {
    ctx.beginPath();
    for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }
  stripe(0, 896, flax);
  stripe(0, 128, ochre);
  stripe(0, 30, ink);
  stripe(38, 5, flax);
  stripe(140, 7, ochre);
  polygon(ochre, 515, 0, 896, 0, 896, 512, 740, 512);
  polygon(ink, 570, 0, 716, 0, 871, 512, 784, 512);
  polygon(flax, 616, 0, 632, 0, 806, 512, 798, 512);
  polygon(ink, 260, 253, 382, 89, 504, 253, 382, 417);
  polygon(flax, 281, 253, 382, 123, 483, 253, 382, 383);
  ctx.fillStyle = ochre;
  ctx.beginPath();
  ctx.arc(382, 253, 66, 0, 2 * Math.PI);
  ctx.fill();
  polygon(ink, 163, 252, 382, 244, 566, 252, 382, 262);
  ctx.fillStyle = "#392723";
  ctx.fillRect(0, 0, 896, 25);
  ctx.fillRect(0, 482, 896, 30);
  ctx.fillRect(0, 459, 896, 6);
  for (let i = 0; i < panels; i++) {
    const x = i * 128;
    const shade = ctx.createLinearGradient(x, 0, x + 128, 0);
    shade.addColorStop(0, "#40150980");
    shade.addColorStop(0.16, "#6b412020");
    shade.addColorStop(0.5, "#fff3d312");
    shade.addColorStop(1, "#4316054a");
    stripe(x, 128, shade);
    stripe(x, 4, "#432417cb");
    polygon("#392723", x, 421, x + 22, 512, x - 22, 512);
    ctx.fillStyle = "#ffe6b1ac";
    for (let j = 8; j < 512; j += 10) ctx.fillRect(x + 6, j, 2, 6);
  }
  // A repeatable coarse weave. Keep it separate from the world's seeded RNG.
  const pixels = ctx.getImageData(0, 0, 896, 512);
  let seed = 57;
  for (let i = 0; i < pixels.data.length; i += 4) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const grain = 24 * (seed / 4294967296 - 0.5) + (i % 12 ? -2 : 6);
    for (let k = 0; k < 3; k++) pixels.data[i + k] += grain;
  }
  ctx.putImageData(pixels, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function shapeSail(geometry, t, open) {
  const { position } = geometry.attributes;
  for (let i = 0; i <= columns; i++) {
    const u = i / columns;
    const rib = Math.abs(Math.sin(Math.PI * panels * u));
    const bow = 1 - u ** 3;
    const fore = 4.5 - 3.8 * u - 5.2 * u * u;
    const aft = -4.4 + 1.9 * Math.sin(u * Math.PI) - 1.5 * u + 0.55 * rib;
    const flex = 0.17 * Math.sin(3.6 * t - 4 * u) * u * u;
    for (let j = 0; j <= rows; j++) {
      const v = j / rows;
      const belly = (0.85 + 0.28 * rib) * Math.sin(Math.PI * v);
      const flutter = Math.sin(17 * t - 19 * u - v * 6) * 0.13 * v ** 4;
      const y = (belly + 0.65 - v) * bow - 0.8 * u * u + flex + flutter;
      const z = THREE.MathUtils.lerp(fore, aft, v);
      position.setXYZ(j * (columns + 1) + i, 11.8 * u * open, y * open, z * open - 3 * u * (1 - open));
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
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 14);
  const sail = new THREE.MeshStandardMaterial({
    map: sailcloth(), side: THREE.DoubleSide, roughness: 0.92,
  });
  const graphite = new THREE.MeshStandardMaterial({ color: 0x342b26, roughness: 0.55, metalness: 0.35 });
  const tube = new THREE.CylinderGeometry(1, 1, 1, 6);
  const up = new THREE.Vector3(0, 1, 0);
  const axis = new THREE.Vector3();
  function spar(radius) {
    const pole = new THREE.Mesh(tube, graphite);
    rig.add(pole);
    return (a, b) => {
      axis.subVectors(b, a);
      pole.position.lerpVectors(a, b, 0.5);
      pole.scale.set(radius, axis.length(), radius);
      pole.quaternion.setFromUnitVectors(up, axis.normalize());
    };
  }
  const point = new THREE.Vector3();
  const ends = [];
  const { leftArmPivot, rightArmPivot, legs } = figure.userData;
  for (const side of [-1, 1]) {
    const half = new THREE.Mesh(geometry, sail);
    half.scale.x = side;
    half.castShadow = CONFIG.shadowEnabled;
    wing.add(half);
    const arm = side === 1 ? leftArmPivot : rightArmPivot;
    const hand = side === 1 ? new THREE.Vector3(0, -2.12, 0) : new THREE.Vector3(-0.9, -1.08, 0.46);
    const grip = new THREE.Mesh(new THREE.SphereGeometry(0.21, 8, 6), graphite);
    rig.add(grip);
    const harness = new THREE.Vector3(side * 0.55, 3.65, -0.42);
    const mast = spar(0.075);
    const lines = [spar(0.028), spar(0.028), spar(0.038)];
    // Use the actual batten end positions so the lines follow the fabric.
    function attach(column, row) {
      point.fromBufferAttribute(geometry.attributes.position, row * (columns + 1) + column);
      point.x *= side;
      return point.applyMatrix4(wing.matrix);
    }
    ends.push(() => {
      grip.position.copy(hand).applyQuaternion(arm.quaternion).add(arm.position);
      mast(harness, attach(0, 5));
      lines[0](grip.position, attach(40, rows));
      lines[1](harness, attach(48, 0));
      lines[2](grip.position, attach(16, 2));
    });
  }
  const keel = spar(0.09);
  const tail = new THREE.Vector3();
  let open = 0;
  return (flight, dt) => {
    open = flight.active ? flight.spread : Math.max(0, open - 4 * dt);
    rig.visible = open > 0.005;
    if (!rig.visible) return;
    const bank = flight.bank * open;
    if (flight.active) {
      leftArmPivot.rotation.x = THREE.MathUtils.lerp(leftArmPivot.rotation.x, -2.45 - bank * 0.32, open);
      rightArmPivot.rotation.set(-2.04 + bank * 0.32, 0, 0);
      legs[0].rotation.x = (0.46 + bank * 0.24) * open;
      legs[1].rotation.x = (0.58 - bank * 0.24) * open;
    }
    wing.position.set(0, 3.4 + open * 5.3, -1.2 + open);
    wing.rotation.set((0.06 + 0.24 * flight.pitch) * open, 0, bank, "ZXY");
    wing.updateMatrix();
    shapeSail(geometry, flight.age, open);
    tail.fromBufferAttribute(geometry.attributes.position, rows * (columns + 1)).applyMatrix4(wing.matrix);
    point.fromBufferAttribute(geometry.attributes.position, 0).applyMatrix4(wing.matrix);
    keel(tail, point);
    for (const pose of ends) pose();
  };
}

let updateWing;
export function applyGliderPose(figure, flight, dt) {
  if (!updateWing && flight.active) updateWing = createWing(figure);
  updateWing?.(flight, dt);
}
