// One smooth skin swept along a two-bone limb and rounded at the joint, so it bends without a
// seam. Used for arms and legs. Rendering only.
//
// A ring is [how far along the limb (0 root, 0.5 joint, 1 end), radius, part?]; `part` names the
// material that starts there.
import * as THREE from "three";

const SIDES = 14;
const ROUND = 0.13; // how much of the limb either side of the joint is curved
const AXES = ["x", "y", "z"];

export function createLimbSkin(rings, materials, makeMesh) {
  const count = rings.length * SIDES;
  const position = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const normal = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const parts = {};
  let part = null;
  rings.forEach((ring, i) => {
    if (ring[2]) part = parts[ring[2]] = [];
    if (i === rings.length - 1 || rings[i + 1][2]) return;
    for (let k = 0; k < SIDES; k += 1) {
      const a = (i * SIDES) + k, b = (i * SIDES) + ((k + 1) % SIDES);
      part.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
    }
  });
  // How fast the radius changes at each ring, for shading flares and cuffs. About 2 units long.
  const slopes = rings.map((ring, i) => {
    const before = ring[2] || i === 0 ? ring : rings[i - 1];
    const after = i === rings.length - 1 || rings[i + 1][2] ? ring : rings[i + 1];
    return THREE.MathUtils.clamp((after[1] - before[1]) / Math.max(0.01, (after[0] - before[0]) * 2), -3, 3);
  });
  const group = new THREE.Group();
  for (const [name, index] of Object.entries(parts)) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", position);
    geometry.setAttribute("normal", normal);
    geometry.setIndex(index);
    const mesh = makeMesh(geometry, materials[name]);
    mesh.frustumCulled = false; // the shape changes every frame, so its bounds are never current
    group.add(mesh);
  }
  return { group, rings, slopes, position, normal };
}

const vec = () => new THREE.Vector3();
const kP = vec(), kT = vec(), kN = vec(), kB = vec(), kA = vec(), kC = vec();

// `bendAxis` is the hinge direction; it must be square to the limb and not change sign suddenly.
export function sweepLimb(skin, root, joint, end, bendAxis) {
  const point = (t, out) => (t < 0.5
    ? out.lerpVectors(root, joint, t * 2)
    : out.copy(joint).addScaledVector(kC.subVectors(end, joint), (t - 0.5) * 2));
  const positions = skin.position.array, normals = skin.normal.array;
  kN.copy(bendAxis);
  let at = 0;
  skin.rings.forEach(([t, radius], i) => {
    const u = (t - (0.5 - ROUND)) / (2 * ROUND);
    if (u > 0 && u < 1) {
      // Quadratic curve through the joint in place of a hard corner.
      point(0.5 - ROUND, kA);
      point(0.5 + ROUND, kB);
      kP.copy(kA).multiplyScalar((1 - u) * (1 - u)).addScaledVector(joint, 2 * u * (1 - u)).addScaledVector(kB, u * u);
      kT.subVectors(joint, kA).multiplyScalar(1 - u).addScaledVector(kB.sub(joint), u).normalize();
    } else {
      point(t, kP);
      kT.subVectors(t < 0.5 ? joint : end, t < 0.5 ? root : joint).normalize();
    }
    kB.crossVectors(kT, kN).normalize();
    const slope = skin.slopes[i], scale = 1 / Math.sqrt(1 + (slope * slope));
    for (let k = 0; k < SIDES; k += 1) {
      const angle = (k / SIDES) * Math.PI * 2, c = Math.cos(angle), n = Math.sin(angle);
      for (const axis of AXES) {
        const out = (kN[axis] * c) + (kB[axis] * n);
        normals[at] = (out - (kT[axis] * slope)) * scale;
        positions[at] = kP[axis] + (out * radius);
        at += 1;
      }
    }
  });
  skin.position.needsUpdate = true;
  skin.normal.needsUpdate = true;
}
