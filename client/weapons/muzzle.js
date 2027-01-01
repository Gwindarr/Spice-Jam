import * as THREE from "three";
import { poseLocalShot } from "../player/weapon-pose.js";
import { raycastWorldCollision } from "../world/collision.js";

const chest = new THREE.Vector3();
const span = new THREE.Vector3();

// Start at the chest if a target or rock is closer than the end of the gun.
export function aimAndGetMuzzle(player, weapon, muzzle, target, out) {
  poseLocalShot(player, weapon, target);
  muzzle.getWorldPosition(out);
  player.userData.upperBody.localToWorld(chest.set(0, 0.75, 0));
  span.subVectors(out, chest);
  const length = span.length();
  span.divideScalar(length);
  if (chest.distanceTo(target) < length + 0.3 || raycastWorldCollision(chest, span, length, 0)) out.copy(chest);
  return out;
}
