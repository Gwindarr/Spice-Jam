import * as THREE from "three";
import { swellHeight, waveHeight } from "./caladan-sea.js";
import { reflectOvercast } from "./caladan-wet.js";

const { sin, cos } = Math;
const { clamp } = THREE.MathUtils;

// Local +Z is forward. The moored skiff uses the same sections for footing
// as the hull mesh, including the narrow bow and the rise of the foredeck.
const sections = [
  [-9, 3.2, 1.2],
  [-3, 3.55, 1.4],
  [3.8, 3.35, 1.6],
  [7.5, 2.3, 2.1],
  [10, 0.12, 2.65],
];
const cabinRoof = { y: 3.64, width: 4.8, height: 0.36, length: 5.4 };

export function skiffDeck(x, z) {
  if (Math.abs(x) <= cabinRoof.width / 2 && Math.abs(z - 1) <= cabinRoof.length / 2)
    return cabinRoof.y + cabinRoof.height / 2;
  for (let i = 1; i < sections.length; i++) {
    const [aft, w, h] = sections[i - 1], [fore, width, height] = sections[i];
    if (z < aft || z > fore) continue;
    const t = (z - aft) / (fore - aft);
    if (Math.abs(x) <= w + (width - w) * t) return h + (height - h) * t;
  }
  return -Infinity;
}

function hullGeometry() {
  const vertices = [],
    indices = [];
  for (const [z, w, h] of sections) {
    const start = vertices.length / 3;
    for (const [x, y] of [
      [-1, h],
      [1, h],
      [0.93, -0.2],
      [0.55, -1.45],
      [0, -2],
      [-0.55, -1.45],
      [-0.93, -0.2],
    ])
      vertices.push(x * w, y, z);
    if (start)
      for (let i = 0; i < 7; i++) {
        const a = start + i,
          b = start + ((i + 1) % 7);
        indices.push(a - 7, a, b, b, b - 7, a - 7);
      }
  }
  for (let i = 1; i < 6; i++) indices.push(0, i, i + 1, 28, 29 + i, 28 + i);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

// Foam is left at previous positions, so the wake curves round a turn.
function createWake(parent) {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec3 local;
      void main(){
        local=position;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 local;
      void main(){
        float spray=fract(sin(dot(floor(local.xz*48.),vec2(37.,97.)))*15413.);
        float edge=1.-smoothstep(.22,1.,length(local.xz));
        gl_FragColor=vec4(.62,.70,.74,edge*(.24+.68*spray));
      }`,
  });
  const foam = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 5), material, 120);
  foam.frustumCulled = false;
  foam.count = 0;
  parent.add(foam);
  const dummy = new THREE.Object3D(),
    trail = [];
  let since = 0;
  function update(dt, time, weather, p, yaw, speed, scale, landing) {
    if (!dt) return;
    if (trail.length && trail[0].p.distanceToSquared(p) > 140 * 140) trail.length = 0;
    since += dt;
    if (speed > 2 && (since > 0.035 || landing)) {
      since = 0;
      trail.unshift({ p: p.clone(), yaw, age: 0, speed, landing });
      if (trail.length > 30) trail.pop();
    }
    let count = 0;
    for (const row of trail) {
      row.age += dt;
      const t = row.age / 1.28;
      if (t >= 1) break;
      for (const side of [-1, 1])
        for (const bow of [true, false]) {
          const splash = row.landing ? Math.sin(Math.min(1, t * 2) * Math.PI) : 0;
          const x = side * ((bow ? 3.1 + t * 12 : 1.6 + t * 3.2) + 9 * splash) * scale;
          const z = (bow ? 2 : -9) * scale - row.age * 4;
          const px = row.p.x + x * cos(row.yaw) + z * sin(row.yaw),
            pz = row.p.z + z * cos(row.yaw) - x * sin(row.yaw);
          const size = (1 - t) * clamp(row.speed / 22, 0, 1) * scale;
          dummy.position.set(px, waveHeight(px, pz, time, weather) + 0.18, pz);
          dummy.rotation.y = row.yaw - (bow ? side * 0.3 : 0);
          dummy.scale.set(size * ((bow ? 1.6 : 2.5) + splash * 3), size * (0.86 + splash * 3), size * 4);
          dummy.updateMatrix();
          foam.setMatrixAt(count++, dummy.matrix);
        }
    }
    foam.count = count;
    foam.instanceMatrix.needsUpdate = true;
  }
  update.clear = () => {
    since = trail.length = foam.count = 0;
  };
  return update;
}

export function createBoat(kind) {
  const group = new THREE.Group(),
    body = new THREE.Group();
  group.name = "Caladan " + kind;
  group.add(body);
  const merchant = kind === "freighter",
    heavy = kind === "corsair",
    patrol = kind === "patrol";
  const scale = merchant ? 2.35 : heavy ? 1.35 : 1;
  const accent = patrol ? 0x49707c : merchant ? 0xab763f : 0xc64527;
  const paint = patrol ? 0xa2adb0 : merchant ? 0x49413d : 0x262e38;
  const steel = 0x333f4a,
    glass = 0x102c39,
    rail = 0x87949a;
  const hull = new THREE.Mesh(
    hullGeometry(),
    new THREE.MeshStandardMaterial({
      color: paint,
      roughness: 0.54,
      metalness: 0.25,
      flatShading: true,
      side: THREE.DoubleSide,
    })
  );
  body.add(hull);
  const parts = [];
  function box(color, x, y, z, w, h, d, roll = 0, pitch = 0, yaw = 0) {
    const dummy = new THREE.Object3D();
    dummy.position.set(x, y, z);
    dummy.scale.set(w, h, d);
    dummy.rotation.set(pitch, yaw, roll);
    dummy.updateMatrix();
    parts.push([dummy.matrix, new THREE.Color(color)]);
  }
  const cabin = merchant ? -5 : 1;
  box(steel, 0, 1.67, cabin, 4.75, 1.1, 5.9);
  box(glass, 0, 2.85, cabin, 4.4, 1.45, 4.95, 0, -0.085);
  box(paint, 0, cabinRoof.y, cabin, cabinRoof.width, cabinRoof.height, cabinRoof.length);
  box(accent, 0, 3.91, cabin, 1.6, 0.2, 5.45);
  box(steel, 0, 5.5, cabin - 1, 0.23, 3.5, 0.23);
  box(rail, 0, 6.5, cabin - 1, 2.8, 0.18, 0.35);
  box(accent, 0, 7, cabin - 2.2, 0.14, 0.95, 2.4, 0, 0.12);
  // Aft access hatch and deck fittings.
  box(steel, 0, 2.7, cabin - 2.5, 0.15, 1.8, 0.19);
  box(rail, 0, 2.06, cabin - 2.56, 4.3, 0.1, 0.18);
  box(rail, 0, 1.65, -8.3, 5.8, 0.13, 0.1);
  for (let j = 0; j < 5; j++) box(steel, 0, 1.37, -4 - j * 0.92, 1.2, 0.15, 0.18);
  for (const s of [-1, 1]) {
    box(accent, s * 3.41, 0.93, -2, 0.26, 0.6, 12.7);
    box(steel, s * 3.13, 1.65, -2, 0.15, 0.15, 12.7);
    for (let j = 0; j < 5; j++) box(rail, s * 3.09, 1.38, -8 + j * 2.9, 0.11, 0.71, 0.12);
    box(rail, s * 1.69, 4.45, cabin - 0.75, 0.11, 2.4, 0.1, 0, -0.16);
    box(s < 0 ? 0xd13828 : 0x15e5ab, s * 2.28, 3.89, cabin - 0.65, 0.25, 0.23, 0.96);
    box(steel, s * 1.5, 2.88, cabin - 2.5, 0.14, 1.66, 0.15);
    box(rail, s * 2.2, 2.85, cabin + 1.95, 0.24, 1.58, 0.26);
    box(steel, s * 1.82, 0.68, -9.1, 1.6, 2, 2.65);
    box(accent, s * 1.82, 1, -10.5, 1.3, 0.67, 0.17);
    for (let j = 0; j < 4; j++) box(glass, s * 1.82, 1.35 - j * 0.21, -10.6, 1.43, 0.09, 0.12);
    box(rail, s * 1.82, 1.67, -9.25, 1.44, 0.13, 1.6);
    if (heavy) {
      const outrigger = hull.clone();
      outrigger.position.set(s * 4.65, -0.2, -1);
      outrigger.scale.set(0.38, 1.25, 0.85);
      body.add(outrigger);
      box(accent, s * 4.5, 1.3, -2, 1.42, 0.41, 11);
      box(steel, s * 3.7, 2, -1, 3.4, 0.36, 4);
    }
    if (patrol) {
      box(steel, s * 1.78, 1.94, -5, 1.9, 1.2, 4.6);
      box(accent, s * 1.78, 2.58, -5, 0.44, 0.1, 4.5);
      for (let j = 0; j < 4; j++) box(glass, s * 1.78, 2.55, -4.5 - j * 0.39, 1.66, 0.16, 0.19);
      box(steel, s * 2.66, 2.2, -5, 0.18, 0.45, 5.4);
      box(rail, s * 2.66, 2.49, -5, 0.12, 0.12, 5.4);
    }
  }
  // Pack crates last so recovery can transfer them without rebuilding the hull.
  const emptyCount = parts.length;
  const cargoHeight = patrol ? 3.42 : 2.14;
  for (const side of [-1, 1]) {
    for (let j = 0; j < (merchant ? 3 : 2); j++) {
      const z = merchant ? j * 2.75 - 0.9 : -4.1 - j * 2.55;
      box(j % 2 ? 0xb0461e : 0xe99b31, side * 1.32, cargoHeight, z, 2.42, 1.55, 2.32);
      for (const band of [-0.8, 0.8]) box(steel, side * 1.32 + band, cargoHeight, z, 0.15, 1.62, 2.4);
    }
  }
  const fittings = new THREE.InstancedMesh(
    new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial({ metalness: 0.27, roughness: 0.56 }),
    parts.length
  );
  parts.forEach(([m, c], i) => {
    fittings.setMatrixAt(i, m);
    fittings.setColorAt(i, c);
  });
  function setCargo(loaded) {
    fittings.count = loaded ? parts.length : emptyCount;
  }
  setCargo(!patrol);
  body.add(fittings);
  reflectOvercast(body);
  body.scale.setScalar(scale);
  const wake = createWake(group);
  const smoke = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1),
    new THREE.MeshBasicMaterial({ color: 0x353438, transparent: true, opacity: 0.65, depthWrite: false }),
    12
  );
  smoke.frustumCulled = false;
  const puff = new THREE.Object3D();
  body.add(smoke);
  // Track the long swell separately from short chop. Once the surface
  // drops away faster than gravity, the boat carries its launch velocity
  // until the keel meets the next wave.
  let previous = 0,
    height = 0,
    up = 0,
    airborne = false;
  function resetRide() {
    previous = height = up = 0;
    airborne = false;
    wake.clear();
  }
  function update(dt, time, weather, p, yaw, speed, damage = 0, bank = 0) {
    if (!dt && airborne) return;
    const water = (d) => waveHeight(p.x + d * sin(yaw), p.z + d * cos(yaw), time, weather);
    const surface = swellHeight(p.x, p.z, time, weather);
    const flying = patrol && dt > 0 && (airborne || speed > 28);
    const next = height + up * dt - 4.905 * dt * dt;
    if (flying && next > surface) {
      height = next;
      up -= 9.81 * dt;
    } else {
      height = surface;
      up = dt ? clamp((surface - previous) / dt, -13, 13) : 0;
    }
    previous = surface;
    const free = THREE.MathUtils.smoothstep(height - surface, 0, 1.2);
    const landing = airborne && free <= 0.25;
    airborne = free > 0.25;
    const chop = 0.6 * water(0) + 0.2 * (water(-5) + water(5)) - surface;
    body.position.set(p.x, height + chop * (1 - free), p.z);
    const tilt = THREE.MathUtils.lerp(
      Math.atan2(water(6) - water(-6), 12),
      Math.atan2(up, Math.max(25, speed)),
      free
    );
    body.rotation.set(-tilt - speed * 0.0011, yaw, 0.04 * sin(time * 1.8) + bank, "YXZ");
    wake(dt, time, weather, p, yaw, airborne ? 0 : speed, scale, landing);
    smoke.count = damage < 0.4 ? 0 : damage >= 1 ? 12 : 5;
    for (let i = 0; i < smoke.count; i++) {
      const t = (time * 0.55 + i / smoke.count) % 1;
      puff.position.set((i % 2 ? 1 : -1) * 1.6 + sin(i) * t, 2 + 10 * t, -8 - 5 * t);
      puff.scale.setScalar((0.6 + 1.8 * t) * (1 - t ** 6));
      puff.updateMatrix();
      smoke.setMatrixAt(i, puff.matrix);
    }
    smoke.instanceMatrix.needsUpdate = true;
  }
  return {
    group,
    body,
    update,
    setCargo,
    resetRide,
    get airborne() {
      return airborne;
    },
    get height() {
      return height;
    },
  };
}
