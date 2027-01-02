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
  return "Hold V alone to hide";
}

// Fit the cloak to the local dune plane once per hiding spot.
export function fitCloak(figure, height, createSandPatch) {
  const d = figure.userData;
  if (!(d.cloakUntil > performance.now())) { releaseCover(d); return; }
  if (d.sandCover) return;
  const { x, z } = figure.position;
  const dx = (height(x+1, z) - height(x-1, z)) / 2;
  const dz = (height(x, z+1) - height(x, z-1)) / 2;
  const normal = new THREE.Vector3(-dx, 1, -dz).normalize();
  const up = new THREE.Vector3(0, 1, 0);
  normal.applyAxisAngle(up, -figure.rotation.y);
  d.coverSlope = new THREE.Quaternion().setFromUnitVectors(up, normal);
  const cloth = d.sandCover = createSandPatch(figure.position);
  cloth.visible = false;
  figure.add(cloth);
  const { position } = cloth.geometry.attributes;
  const base = new Float32Array(position.count);
  const lift = new Float32Array(position.count);
  const sin = Math.sin(figure.rotation.y), cos = Math.cos(figure.rotation.y);
  for (let i = 0; i < position.count; i++) {
    const dx = position.getX(i) - x, dz = position.getZ(i) - z;
    const u = (dx * cos - dz * sin) / 1.65, v = (dx * sin + dz * cos) / 3.15;
    // An uneven hem disappears below the actual dune, leaving a shallow ridge.
    const r = u * u + v * v + .09 * Math.sin(6 * v + 3 * u);
    lift[i] = (1 - smooth(r, 0, 1)) * (1 + .07 * Math.sin(9 * u + v));
    base[i] = position.getY(i) - .045;
  }
  d.coverShape = { base, lift };
}

export function releaseCover(d) {
  if (!d.sandCover) return;
  d.sandCover.removeFromParent();
  d.sandCover.geometry.dispose();
  d.sandCover = d.coverShape = d.coverSlope = null;
  d.packGroup.visible = d.cloakMesh.visible = d.scarfTailMesh.visible = true;
  d.cloakReach = 0;
  if (d.rollPivot) d.rollPivot.visible = true;
}

export function poseCloak(figure, pivot) {
  const d = figure.userData;
  const left = d.cloakUntil - performance.now();
  if (!(left > 0) || d.deathBody || !d.crouching) {
    releaseCover(d);
    return;
  }
  const cloth = d.sandCover;
  if (!cloth) return;
  const age = duration - left;
  const down = smooth(age, 0, settle * .72);
  const pull = smooth(age, settle * .24, settle);
  const slip = 1 - smooth(left, 0, warning);
  d.cloakReach = smooth(age, 0, 430) * (1 - smooth(age, 700, settle));
  d.packGroup.visible = d.cloakMesh.visible = d.scarfTailMesh.visible = pull < .6;
  pivot.rotation.x = 1.49 * down;
  pivot.position.set(0, .02 * down, -1.8 * down);
  pivot.quaternion.premultiply(d.coverSlope);
  pivot.position.applyQuaternion(d.coverSlope);
  // Once covered, render the sand-covered silhouette in place of the underlying
  // rig. The figure, hit tests and simulation stay at their original positions.
  pivot.visible = pull < .8;
  cloth.visible = pull > 0;
  if (!cloth.visible) return;
  // Tile vertices are already in world space. Cancel the parent transform,
  // including any turn or interpolation of the player under the cover.
  figure.updateWorldMatrix(true, false);
  cloth.matrix.copy(figure.matrixWorld).invert();
  cloth.matrixWorldNeedsUpdate = true;
  const { base, lift } = d.coverShape;
  const { position } = cloth.geometry.attributes;
  // Keep the dune normals so grazing light stays continuous across the hem.
  const breath = .006 * Math.sin(age * .003);
  const rise = 1.35 * smooth(pull, 0, .8) * (1 - smooth(pull, .8, 1));
  const height = rise + pull * (.098 + breath + .31 * slip);
  for (let i = 0; i < position.count; i++) position.setY(i, base[i] + lift[i] * height);
  position.needsUpdate = true;
}
