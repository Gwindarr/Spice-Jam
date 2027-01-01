import * as THREE from "three";
import { CONFIG } from "../config.js";
import { raycastWorldCollision } from "../world/collision.js";
import { sampleGroundHeight } from "../world/arrakis/terrain.js";

const tempProjectileClosest = new THREE.Vector3();
const tempProjectileDelta = new THREE.Vector3();
const aimDirection = new THREE.Vector3();

export function segmentHitsSphere(start, end, center, radius) {
  tempProjectileDelta.subVectors(end, start);
  const lenSq = tempProjectileDelta.lengthSq();
  if (lenSq < 0.000001) {
    return start.distanceToSquared(center) <= radius * radius;
  }

  const t = THREE.MathUtils.clamp(
    tempProjectileClosest.subVectors(center, start).dot(tempProjectileDelta) / lenSq,
    0,
    1
  );
  tempProjectileClosest.copy(start).addScaledVector(tempProjectileDelta, t);
  return tempProjectileClosest.distanceToSquared(center) <= radius * radius;
}

export function getWorldAimPoint(camera, out) {
  camera.getWorldDirection(aimDirection);
  const dir = aimDirection;
  const camPos = camera.position;

  // Rock/geometry hit
  const rockHit = raycastWorldCollision(camPos, dir, CONFIG.lasgunRange, 0.3);
  let aimDist = rockHit ? rockHit.distance : CONFIG.lasgunRange;

  // March along ray to find terrain intersection (cap at 300 — beyond fog)
  const marchMax = Math.min(aimDist, 300);
  const stepSize = 5;
  const steps = Math.ceil(marchMax / stepSize);
  for (let i = 1; i <= steps; i += 1) {
    const d = Math.min(i * stepSize, marchMax);
    const rx = camPos.x + dir.x * d;
    const rz = camPos.z + dir.z * d;
    if (camPos.y + dir.y * d <= sampleGroundHeight(rx, rz)) {
      aimDist = d;
      break;
    }
  }

  out.copy(camPos).addScaledVector(dir, aimDist);
  return out;
}
