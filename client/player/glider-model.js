// The ribs define the wing plan. Skin and rigging share their moving endpoints.
import * as THREE from "three";
import { CONFIG } from "../config.js";
import { MAX_RIDGE_LIFT } from "../world/arrakis/ridge-lift.js";
import { mulberry32 } from "../world/seed.js";

// Span, leading edge, trailing edge, height above the keel.
const ribs = [
  [0,     2.75, -2.35,  0.18],
  [1.6,   1.9,  -1.4,   0.36],
  [3.26,  0.95, -1.65,  0.14],
  [4.92, -0.15, -2.05, -0.28],
  [6.4,  -1.6,  -2.65, -0.42],
];
const panels = ribs.length - 1;
const halfSpan = ribs[panels][0];
// The wing unfolds from the slim folded frame worn on the back.
const stowHeight = 2.04, stowDepth = -1.04;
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

// The folded wing worn flat against the back: cloth pleated between the folded spars,
// no wider than the shoulders and no thicker than a hand.
function createStow(figure) {
  const stow = new THREE.InstancedMesh(
    new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.92 }), 24
  );
  stow.name = "Stowed glider";
  // Nest the folded spars between the pack and the torso in pack-local space.
  stow.position.set(0, -0.1, 0.1);
  stow.rotation.x = 0.1;
  stow.count = 0;
  const part = new THREE.Object3D();
  function add(x, y, z, w, h, d, color, tilt = 0) {
    part.position.set(x, y, z);
    part.rotation.set(0, 0, tilt);
    part.scale.set(w, h, d);
    part.updateMatrix();
    stow.setMatrixAt(stow.count, part.matrix);
    stow.setColorAt(stow.count++, new THREE.Color(color));
  }
  // Pleats of sailcloth, narrowing toward the waist.
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 0.15;
    add(x, 0, 0, 0.13, 1.5 - 0.1 * Math.abs(i - 2), 0.1, i % 2 ? 0xbfa172 : 0xcab082, -x * 0.12);
  }
  for (const side of [-1, 1]) {
    // Folded leading-edge spars outside the cloth, and the quarter-ribs lying over it.
    add(side * 0.4, 0.04, -0.01, 0.05, 1.66, 0.07, 0x463224, -side * 0.05);
    add(side * 0.2, 0, -0.07, 0.035, 1.4, 0.035, 0x61472e, -side * 0.03);
    add(side * 0.4, 0.86, -0.01, 0.075, 0.09, 0.09, 0xb69260);
    // Shoulder straps.
    add(side * 0.3, 0.52, 0.2, 0.09, 0.07, 0.42, 0x493220);
    add(side * 0.3, -0.5, 0.18, 0.09, 0.07, 0.38, 0x493220);
  }
  add(0, 0.42, -0.07, 0.86, 0.07, 0.03, 0x493220);
  add(0, -0.42, -0.07, 0.8, 0.07, 0.03, 0x493220);
  add(0, 0.42, -0.09, 0.1, 0.1, 0.03, 0xb3935c);
  figure.userData.packGroup.add(stow);
  return stow;
}

// Every pilot's wing is cut from the same two cloths.
const cloths = {};

function createWing(figure, stow) {
  const rig = new THREE.Group();
  rig.name = "Fabric glider";
  figure.add(rig);
  const wing = new THREE.Group();
  wing.name = "Glider sail";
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
  const { arms } = figure.userData.armState;
  for (const side of [-1, 1]) {
    const sail = new THREE.MeshStandardMaterial({
      map: cloths[side] ??= sailcloth(57 + side), side: THREE.DoubleSide, roughness: 0.97,
    });
    const half = new THREE.Mesh(geometry, sail);
    half.scale.x = side;
    half.castShadow = CONFIG.shadowEnabled;
    wing.add(half);
    const hand = side === 1 ? arms.left.hand : arms.right.hand;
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
      grip.copy(hand.position).add(figure.userData.armState.rig.position);
      spar(harness, attach(a, 0, 5), 0.045);
      spar(grip, attach(a, panels - 1, rows), 0.022);
      spar(harness, attach(a, panels, 0), 0.024);
      spar(grip, attach(a, 2, 1), 0.03);
    });
  }
  let open = 0;
  return (flight, dt) => {
    open = flight.active ? flight.spread : Math.max(0, open - 4 * dt);
    // Lift the folded panels up behind the hood as they spread.
    const raise = THREE.MathUtils.smoothstep(open, 0, 0.52);
    const spread = THREE.MathUtils.smoothstep(open, 0.2, 1);
    // The folded wing leaves the back as the panels start to spread.
    stow.visible = spread === 0;
    rig.visible = spread > 0;
    if (!rig.visible) return;
    const bank = flight.bank * open;
    // The loaded wing bows up at the tips and pitches slightly nose-up.
    const pressure = (flight.ridgeLift || 0) / MAX_RIDGE_LIFT;
    wing.position.set(0, lerp(stowHeight, 6.5, raise) + 0.15 * pressure, stowDepth + spread);
    wing.rotation.set((0.03 + 0.55 * flight.pitch - 0.055 * pressure) * open, 0, bank, "ZXY");
    wing.updateMatrix();
    shapeSail(geometry, flight.age, spread, pressure);
    frame.count = 0;
    for (const pose of ends) pose();
    frame.userData.colored = true;
    frame.instanceMatrix.needsUpdate = true;
  };
}

// Each figure keeps its own folded frame and wing, so other players' wings show too.
export function applyGliderPose(figure, flight, dt) {
  const worn = figure.userData.gliderRig ??= {};
  // Worn only by someone who can glide, so what shows is what they have.
  if (!flight.enabled) {
    if (worn.updateWing) worn.updateWing({ ...flight, active: false }, dt);
    if (worn.stow) worn.stow.visible = false;
    return;
  }
  worn.stow ??= createStow(figure);
  if (!worn.updateWing) worn.stow.visible = true;
  if (!worn.updateWing && flight.active) worn.updateWing = createWing(figure, worn.stow);
  worn.updateWing?.(flight, dt);
}

// Remote Fremen deploy their wings when the server reports a glide.
export function updateRemoteGlider(rp, delta) {
  const wing = rp.wing ??= { enabled: false, active: false, age: 0, spread: 0, bank: 0, pitch: 0, ridgeLift: 0, yaw: 0 };
  wing.enabled = rp.data.team === "fremen" && rp.mesh.visible && !rp.data.vehicle;
  wing.active = wing.enabled && Boolean(rp.data.gliding);
  wing.age = wing.active ? wing.age + delta : 0;
  wing.spread = THREE.MathUtils.smoothstep(wing.age, 0, 0.38);
  // Lean into the turn they are making.
  const turn = Math.atan2(Math.sin(rp.mesh.rotation.y - wing.yaw), Math.cos(rp.mesh.rotation.y - wing.yaw));
  wing.yaw = rp.mesh.rotation.y;
  const lean = wing.active && delta > 0 ? THREE.MathUtils.clamp(-turn / delta * 0.5, -0.62, 0.62) : 0;
  wing.bank = THREE.MathUtils.damp(wing.bank, lean, 4, delta);
  applyGliderPose(rp.mesh, wing, delta);
}
