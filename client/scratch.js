// Reusable vectors and shapes, so per-frame code allocates nothing. Valid only within one
// function call.
import * as THREE from "three";
import { Capsule } from "three/addons/math/Capsule.js";
import { CONFIG } from "./config.js";

export const tempForward = new THREE.Vector3();
export const tempRight = new THREE.Vector3();
export const tempUp = new THREE.Vector3(0, 1, 0);
export const tempWormTarget = new THREE.Vector3();
export const tempClusterCenter = new THREE.Vector3();
// TODO: rename these — tempKnife* vars are reused across knife/maula/lasgun as generic temp vectors
export const tempKnifeDir = new THREE.Vector3();
export const tempKnifeOffset = new THREE.Vector3();
export const tempMaulaOrigin = new THREE.Vector3();
export const tempProjectileCenter = new THREE.Vector3();
export const tempProjectileDelta = new THREE.Vector3();
const tempYAxis = new THREE.Vector3(0, 1, 0);
export const tempLasgunAimPoint = new THREE.Vector3();
export const tempSupportNormal = new THREE.Vector3();
export const tempPlayerCapsule = new Capsule(new THREE.Vector3(), new THREE.Vector3(), CONFIG.playerCollisionRadius);
export const tempCapsuleHit = {
  normal: new THREE.Vector3(),
  depth: 0,
};
