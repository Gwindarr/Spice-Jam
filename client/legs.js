// Legs with knees, tall boots and feet. Rendering only. The walk, climb and ride code turn each
// hip (`hips[i].rotation.x`, positive is back); the knees and feet follow from that here.
import * as THREE from "three";
import { createLimbSkin, sweepLimb } from "./limb-skin.js";

const THIGH = 0.82;
const SHIN = 0.8;
const HIP = { x: 0.27, y: 1.32, z: 0 };
const SOLE = -0.56; // the ground, in the figure's own space

// Trousers bagged into tall boots: 0 hip, 0.5 knee, 1 ankle.
const RINGS = [
  [-0.1, 0.2, "trousers"], [0, 0.275], [0.1, 0.285], [0.24, 0.262], [0.38, 0.225], [0.46, 0.2], [0.5, 0.2], [0.55, 0.215],
  [0.6, 0.228], [0.645, 0.23], [0.665, 0.2],
  [0.65, 0.222, "boot"], [0.665, 0.236], [0.69, 0.222], [0.76, 0.208], [0.86, 0.178], [0.95, 0.158], [1.02, 0.165], [1.1, 0.15],
];
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const HINGE = vec(1, 0, 0);
const hip = vec(), knee = vec(), ankle = vec();

// Side outline of a boot foot, [forward, up] from the ankle, extruded to `width`.
function footPart(points, width, material, makeMesh) {
  const shape = new THREE.Shape();
  points.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  shape.closePath();
  const bevel = 0.03;
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: width - (bevel * 2), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3 });
  geometry.translate(0, 0, -(width - (bevel * 2)) / 2);
  geometry.rotateY(-Math.PI / 2);
  return makeMesh(geometry, material);
}

export function createLegs({ makeMesh, trousers, sole }) {
  const rig = new THREE.Group();
  const leather = new THREE.MeshStandardMaterial({ color: 0x4a3527, roughness: 0.8 });
  const hips = [], legs = [];
  const base = SOLE - (HIP.y - THIGH - SHIN); // sole height below a straight leg's ankle
  for (const side of [-1, 1]) {
    const skin = createLimbSkin(RINGS, { trousers, boot: leather }, makeMesh);
    const foot = new THREE.Group();
    foot.add(
      footPart([[-0.17, 0.1], [0.13, 0.1], [0.2, 0], [0.36, -0.07], [0.44, -0.14], [0.44, base + 0.05], [-0.18, base + 0.05]], 0.3, leather, makeMesh),
      footPart([[-0.2, base + 0.075], [0.47, base + 0.075], [0.45, base], [0.12, base], [0.08, base + 0.02], [-0.02, base + 0.02], [-0.05, base], [-0.2, base]], 0.33, sole, makeMesh)
    );
    const strap = makeMesh(new THREE.TorusGeometry(0.168, 0.022, 6, 18), sole);
    strap.rotation.x = Math.PI / 2;
    strap.position.y = 0.07;
    foot.add(strap);
    rig.add(skin.group, foot);
    hips.push(new THREE.Object3D());
    legs.push({ side, skin, foot });
  }
  return { rig, hips, legs };
}

export function solveLegs(data) {
  const { legs, hips } = data.legRig;
  const walk = data.strideAmount ?? 0;
  const climb = data.climbAmount ?? 0;
  const ride = data.ridePose ?? 0;
  legs.forEach((leg, i) => {
    // A leg folds as it comes forward and straightens to take the weight.
    const forward = Math.max(0, -Math.cos(data.stride ?? 0) * (i === 0 ? 1 : -1));
    let thigh = hips[i].rotation.x - (forward * walk * 0.42) - (0.05 + (0.32 * climb) + (0.3 * ride));
    let bend = 0.1 + (forward * walk * 1.15) + (1.25 * climb) + (0.6 * ride);
    thigh = Math.max(-1.7, thigh);
    bend = Math.min(2, bend);
    hip.set(leg.side * HIP.x, HIP.y, HIP.z);
    knee.set(leg.side * 0.03, -Math.cos(thigh) * THIGH, -Math.sin(thigh) * THIGH).add(hip);
    const shin = thigh + bend;
    ankle.set(0, -Math.cos(shin) * SHIN, -Math.sin(shin) * SHIN).add(knee);
    sweepLimb(leg.skin, hip, knee, ankle, HINGE);
    leg.foot.position.copy(ankle);
    // Flat on the ground, toe trailing while the leg swings through.
    leg.foot.rotation.x = (forward * walk * 0.55) + (Math.max(0, shin) * 0.45 * walk);
  });
}
