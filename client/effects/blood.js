// A little blood where a blade meets an unshielded body: drops that arc, land and soak into the ground.
import * as THREE from "three";
import { scene } from "../main.js";
import { samplePlayerGroundHeight } from "../world/arrakis/terrain.js";

const DROPS = 120, SOAK = 7;
const drops = [];
const spare = new THREE.Object3D(), hidden = new THREE.Matrix4().makeScale(0, 0, 0);
const UP = new THREE.Vector3(0, 1, 0), way = new THREE.Vector3();
let mesh = null, cursor = 0;

function build() {
  mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 7, 5),
    new THREE.MeshStandardMaterial({ color: 0x8a0a08, emissive: 0x2a0202, roughness: 0.3 }), DROPS);
  mesh.name = "Blood";
  mesh.frustumCulled = false;
  for (let i = 0; i < DROPS; i += 1) {
    drops.push({ at: new THREE.Vector3(), speed: new THREE.Vector3(), size: 0, age: Infinity, landed: false });
    mesh.setMatrixAt(i, hidden);
  }
  scene.add(mesh);
}

// `cut` is the direction of the blade.
export function spillBlood(position, cut, count = 24) {
  if (!mesh) build();
  for (let i = 0; i < count; i += 1) {
    const drop = drops[cursor];
    cursor = (cursor + 1) % DROPS;
    const out = 2.5 + Math.random() * 5;
    drop.at.copy(position);
    drop.speed.set(cut.x * out + (Math.random() - 0.5) * 4, 1 + Math.random() * 4, cut.z * out + (Math.random() - 0.5) * 4);
    drop.size = 0.014 + Math.random() ** 2 * 0.032;
    drop.age = 0;
    drop.landed = false;
  }
}

export function updateBlood(delta) {
  if (!mesh) return;
  let live = false;
  for (let i = 0; i < DROPS; i += 1) {
    const drop = drops[i];
    if (drop.age === Infinity) continue;
    live = true;
    drop.age += delta;
    if (!drop.landed) {
      drop.speed.y -= 22 * delta;
      drop.at.addScaledVector(drop.speed, delta);
      const ground = samplePlayerGroundHeight(drop.at.x, drop.at.z, drop.at.y);
      if (drop.at.y <= ground) { drop.at.y = ground + 0.02; drop.landed = true; drop.age = 0; }
      else if (drop.age > 3) drop.age = SOAK;
    }
    if (drop.age >= SOAK) {
      drop.age = Infinity;
      mesh.setMatrixAt(i, hidden);
      continue;
    }
    const left = drop.landed ? Math.min(1, (SOAK - drop.age) / 2) : 1;
    spare.position.copy(drop.at);
    spare.quaternion.identity();
    if (drop.landed) spare.scale.set(drop.size * 3 * left, 0.01, drop.size * 3 * left);
    else { // drawn out along its flight
      spare.quaternion.setFromUnitVectors(UP, way.copy(drop.speed).normalize());
      spare.scale.set(drop.size, drop.size * (1 + drop.speed.length() * 0.45), drop.size);
    }
    spare.updateMatrix();
    mesh.setMatrixAt(i, spare.matrix);
  }
  if (live) mesh.instanceMatrix.needsUpdate = true;
}
