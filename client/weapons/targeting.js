import * as THREE from "three";
import { bodyCenter } from "../player/player-model.js";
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

const targetCenter = new THREE.Vector3();
const rayPoint = new THREE.Vector3();

// Start at the terrain or rock hit. Only nearer targets can shorten the shot.
// Beams follow the target center. Projectiles stay on the camera ray.
export function snapWeaponAim(origin, forward, aimPoint, weapon, { npcs, dummies, shieldedDummies, remotePlayers }) {
  const beam = weapon === "lasgun";
  const padding = beam ? 0.6 : 0.3;
  let nearest = aimPoint.distanceTo(origin);

  function consider(radius) {
    const distance = rayPoint.subVectors(targetCenter, origin).dot(forward);
    if (distance < 0.5 || distance >= nearest) return;
    rayPoint.copy(origin).addScaledVector(forward, distance);
    if (rayPoint.distanceTo(targetCenter) < radius) {
      nearest = distance;
      aimPoint.copy(beam ? targetCenter : rayPoint);
    }
  }

  function checkPivot(pivot, radius) {
    pivot.getWorldPosition(targetCenter);
    consider(radius + padding);
  }

  for (const npc of npcs) {
    if (npc.dead) continue;
    checkPivot(npc.headDot, npc.headHitRadius);
    checkPivot(npc.targetPivot, npc.bodyHitRadius);
  }
  for (const dummy of dummies) {
    if (!dummy || dummy.dead) continue;
    checkPivot(dummy.headDot, CONFIG.trainingDummyHeadRadius);
    checkPivot(dummy.targetPivot, CONFIG.trainingDummyHitRadius);
  }
  if (weapon !== "maula") {
    for (const dummy of shieldedDummies) {
      if (!dummy || dummy.dead) continue;
      if (beam) checkPivot(dummy.headDot, CONFIG.trainingDummyHeadRadius);
      checkPivot(dummy.targetPivot, CONFIG.trainingDummyHitRadius);
    }
  }
  for (const rp of remotePlayers.values()) {
    if (rp.dead || rp.data.vehicle) continue;
    bodyCenter(rp.mesh, targetCenter);
    consider(1.4 + (beam ? 1.2 : padding));
    rp.mesh.userData.headAnchor.getWorldPosition(targetCenter);
    consider(0.55 + (beam ? 1.0 : padding));
  }
  return nearest;
}
