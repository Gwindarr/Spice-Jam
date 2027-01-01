import * as THREE from "three";
import "../../shared/sand-cloak.js";

const { duration, settle, warning, step } = globalThis.SandCloak;
const smooth = THREE.MathUtils.smoothstep;

export function updateCloak(data, keys, eligible, position) {
  const still = !keys.KeyW && !keys.KeyS && !keys.KeyA && !keys.KeyD && !keys.Space &&
    !keys.KeyE && !keys.KeyQ && Math.hypot(data.velocity.x, data.velocity.z) < .5;
  return step(data, keys.KeyV, eligible && still, position, performance.now());
}

export function concealed(data, distance, now = performance.now()) {
  const left = data.cloakUntil - now;
  return left > 0 && left <= duration - settle && distance > 6;
}

export function cloakStatus(data, now = performance.now()) {
  const left = data.cloakUntil - now;
  if (left > 0) {
    const mode = left > duration - settle ? "Covering" : left <= warning ? "Cloak slipping" : "Concealed";
    return mode + " · " + Math.ceil(left / 1000) + "s";
  }
  if (data.cloakReady > now) return "Cloak ready in " + Math.ceil((data.cloakReady - now) / 1000) + "s";
  return "Hold V to hide";
}

// Fit the cloak to the local dune plane once per hiding spot.
export function fitCloak(figure, height) {
  const d = figure.userData;
  if (!d.cloakUntil) { d.coverSlope = null; return; }
  if (d.coverSlope) return;
  const { x, z } = figure.position;
  const dx = (height(x+1, z) - height(x-1, z)) / 2;
  const dz = (height(x, z+1) - height(x, z-1)) / 2;
  const normal = new THREE.Vector3(-dx, 1, -dz).normalize();
  const up = new THREE.Vector3(0, 1, 0);
  normal.applyAxisAngle(up, -figure.rotation.y);
  d.coverSlope = new THREE.Quaternion().setFromUnitVectors(up, normal);
}

// The hem spreads out from the shoulders and the hood slides over last.
// A shallow ridge over the pack and uneven pleats keep a silhouette in grazing light.
function makeCover(figure) {
  const geometry = new THREE.PlaneGeometry(2, 2, 24, 32);
  const cloth = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    color: 0xc79b69, roughness: 1, side: THREE.DoubleSide,
  }));
  cloth.receiveShadow = true;
  cloth.castShadow = true;
  figure.add(cloth);
  return cloth;
}

export function poseCloak(figure, pivot) {
  const d = figure.userData;
  const left = d.cloakUntil - performance.now();
  if (!(left > 0) || d.deathBody || !d.crouching) {
    if (d.sandCover) {
      d.sandCover.visible = false;
      d.packGroup.visible = d.cloakMesh.visible = d.scarfTailMesh.visible = true;
      d.cloakReach = 0;
    }
    return;
  }
  const age = duration - left;
  const down = smooth(age, 0, settle * .72);
  const pull = smooth(age, settle * .24, settle);
  const slip = 1 - smooth(left, 0, warning);
  d.cloakReach = smooth(age, 0, 430) * (1 - smooth(age, 700, settle));
  d.packGroup.visible = d.cloakMesh.visible = d.scarfTailMesh.visible = pull < .6;
  pivot.rotation.x = 1.49 * down;
  pivot.position.set(0, .02 * down, -1.8 * down);
  const cloth = d.sandCover ??= makeCover(figure);
  cloth.visible = pull > 0;
  if (d.coverSlope) {
    cloth.quaternion.copy(d.coverSlope);
    pivot.quaternion.premultiply(d.coverSlope);
    pivot.position.applyQuaternion(d.coverSlope);
  }
  const { position, uv } = cloth.geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i) * 2 - 1, v = uv.getY(i) * 2 - 1;
    const edge = (1 - u*u) * (1 - v*v);
    const fold = .105 * Math.cos(u * 19 + v * 2 + Math.sin(v * 7 + age * .002))
      + .04 * Math.sin(31 * u - 5 * v);
    const x = u * (1.85 + .16 * v + .09 * Math.sin(v * 8)) * (.42 + .58 * pull);
    const z = .15 + v * 3.1 * pull - .55 * slip * (v + 1);
    const y = -.08 + (1.48 + .1 * v + fold) * edge ** .78 + (1 - pull) * 1.6;
    position.setXYZ(i, x, y, z);
  }
  position.needsUpdate = true;
  cloth.geometry.computeVertexNormals();
}
