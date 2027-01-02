// Rock collision: raycasts, standing support, and pushing the player out of rock.
import { CALADAN, onCaladan } from "./planets.js";
import * as THREE from "three";
import { MeshBVH, StaticGeometryGenerator } from "three-mesh-bvh";
import { CONFIG, randomRange } from "../config.js";
import { getAllTrainingDummies } from "../weapons/training-dummies.js";
import { npcs } from "../missions/npcs.js";
import { buildRockField } from "./arrakis/scenery.js";
import { tempCapsuleHit, tempPlayerCapsule, tempSupportNormal } from "../scratch.js";
import { insideFloor } from "./arrakis/sietch-site.js";
import { mulberry32 } from "./seed.js";
import {
  getRockPatchBaseHeight, getRockPatchTopY, isInStartZone, sampleDuneHeight, sampleGroundHeight,
  sampleRockPatchHeight, sampleSlopeAngle, shortestAngleDelta,
} from "./arrakis/terrain.js";

let getShieldedDummies, getWorldCollisionMesh, mapSeed, player, rockMaterial, rockPatches, scene, terrain;
export function configureCollision(dependencies) {
  ({ getShieldedDummies, getWorldCollisionMesh, mapSeed, player, rockMaterial, rockPatches, scene, terrain } = dependencies);
}

const ROCK_PLATFORMS = [];
const ROCK_COLLIDERS = [];
const tempCollisionBox = new THREE.Box3();
const tempCollisionMatrix = new THREE.Matrix4();
const tempCollisionNormalMatrix = new THREE.Matrix3();
const tempCollisionSegment = new THREE.Line3();
const tempCollisionLocalNormal = new THREE.Vector3();
const tempCollisionWorldNormal = new THREE.Vector3();
const tempCollisionAccumulatedNormal = new THREE.Vector3();
const tempCollisionTrianglePoint = new THREE.Vector3();
const tempCollisionCapsulePoint = new THREE.Vector3();
const tempStaticRay = new THREE.Ray();
const tempSupportRayOrigin = new THREE.Vector3();
const tempDown = new THREE.Vector3(0, -1, 0);

function registerRockVolume(inst, options = {}) {
  const {
    walkable = false,
    platformRadiusScale = 0.56,
    colliderRadiusScale = 0.84,
    radiusOverride = null,
    radiusXOverride = null,
    radiusZOverride = null,
    platformRadiusOverride = null,
    platformRadiusXOverride = null,
    platformRadiusZOverride = null,
    topYOverride = null,
    bottomYOverride = null,
  } = options;
  const baseRadiusX = inst.sx * 0.82;
  const baseRadiusZ = inst.sz * 0.82;
  const colliderRadiusX = radiusXOverride ?? radiusOverride ?? (baseRadiusX * colliderRadiusScale);
  const colliderRadiusZ = radiusZOverride ?? radiusOverride ?? (baseRadiusZ * colliderRadiusScale);
  const topY = topYOverride ?? (inst.y + (inst.sy * 0.5));
  const bottomY = bottomYOverride ?? (inst.y - (inst.sy * 0.5));
  let platformRadiusX = 0;
  let platformRadiusZ = 0;
  const rotY = inst.rotY ?? 0;

  if (walkable) {
    platformRadiusX = platformRadiusXOverride ?? platformRadiusOverride ?? (baseRadiusX * platformRadiusScale);
    platformRadiusZ = platformRadiusZOverride ?? platformRadiusOverride ?? (baseRadiusZ * platformRadiusScale);
    ROCK_PLATFORMS.push({
      x: inst.x,
      z: inst.z,
      radiusX: platformRadiusX,
      radiusZ: platformRadiusZ,
      topY,
      rotY,
    });
  }

  ROCK_COLLIDERS.push({
    x: inst.x,
    z: inst.z,
    radiusX: colliderRadiusX,
    radiusZ: colliderRadiusZ,
    bottomY,
    topY,
    walkable,
    platformRadiusX,
    platformRadiusZ,
    rotY,
  });
}

function isPointInsideOrientedEllipse(worldX, worldZ, shape, padding = 0) {
  const dx = worldX - shape.x;
  const dz = worldZ - shape.z;
  const rotY = shape.rotY ?? 0;
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const localX = (dx * cos) + (dz * sin);
  const localZ = (-dx * sin) + (dz * cos);
  const radiusX = Math.max(0.001, (shape.radiusX ?? shape.radius ?? 0) + padding);
  const radiusZ = Math.max(0.001, (shape.radiusZ ?? shape.radius ?? 0) + padding);
  return ((localX * localX) / (radiusX * radiusX)) + ((localZ * localZ) / (radiusZ * radiusZ)) <= 1;
}

export function buildRockInstances() {
  return buildRockField({
    CONFIG,
    MAP_SEED: mapSeed,
    ROCK_PATCHES: rockPatches,
    terrain,
    ROCK_PLATFORMS,
    ROCK_COLLIDERS,
    rockMaterial,
    getRockPatchBaseHeight,
    getRockPatchTopY,
    isInStartZone,
    mulberry32,
    randomRange,
    registerRockVolume,
    sampleDuneHeight,
    sampleGroundHeight,
    sampleRockPatchHeight,
    sampleSlopeAngle,
    shortestAngleDelta,
  });
}

export function generateCollisionBVH(mesh) {
  mesh.updateMatrixWorld(true);
  let collisionGeometry;
  if (mesh.isMesh) {
    collisionGeometry = mesh.geometry.clone();
    collisionGeometry.applyMatrix4(mesh.matrixWorld);
  } else {
    const generator = new StaticGeometryGenerator(mesh);
    generator.attributes = ["position"];
    collisionGeometry = generator.generate();
  }
  collisionGeometry.computeBoundingBox();
  collisionGeometry.computeBoundingSphere();
  collisionGeometry.boundsTree = new MeshBVH(collisionGeometry);

  const collider = new THREE.Mesh(
    collisionGeometry,
    new THREE.MeshBasicMaterial({
      color: 0x00ff88,
      wireframe: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );
  collider.name = `${mesh.name || "StaticCollisionGroup"}BVH`;
  collider.visible = false;
  scene.add(collider);
  collider.updateMatrixWorld(true);
  return collider;
}

const nearSurface = { point: new THREE.Vector3() };

// Static geometry is baked in world space. A bounded query skips distant rocks.
export function distanceToScenery(point, radius) {
  const tree = getWorldCollisionMesh()?.geometry.boundsTree;
  return tree?.closestPointToPoint(point, nearSurface, 0, radius)?.distance ?? Infinity;
}

export function raycastWorldCollision(origin, direction, maxDistance, minDistance = 0) {
  return raycastCollider(getWorldCollisionMesh(), origin, direction, maxDistance, minDistance);
}

// Static geometry and the terrain height field can both block a sight line.
const pathOrigin = new THREE.Vector3(), pathDir = new THREE.Vector3();
export function clearPath(from, to) {
  pathOrigin.copy(from);
  pathDir.subVectors(to, from);
  const length = pathDir.length();
  pathDir.normalize();
  if (raycastWorldCollision(pathOrigin, pathDir, length, .2)) return false;
  for (let d = 4; d < length; d += 5) {
    const y = sampleGroundHeight(from.x + pathDir.x * d, from.z + pathDir.z * d);
    if (y > from.y + pathDir.y * d) return false;
  }
  return true;
}

function raycastCollider(mesh, origin, direction, maxDistance, minDistance = 0) {
  if (!mesh?.geometry?.boundsTree || maxDistance <= minDistance) return null;

  tempCollisionMatrix.copy(mesh.matrixWorld).invert();
  tempStaticRay.origin.copy(origin).addScaledVector(direction, minDistance).applyMatrix4(tempCollisionMatrix);
  tempStaticRay.direction.copy(direction).transformDirection(tempCollisionMatrix);

  const hit = mesh.geometry.boundsTree.raycastFirst(tempStaticRay, THREE.DoubleSide);
  if (!hit) return null;

  hit.point.applyMatrix4(mesh.matrixWorld);
  hit.distance = origin.distanceTo(hit.point);
  return hit.distance <= maxDistance ? hit : null;
}

export function getWorldCollisionHitNormal(hit, out = tempSupportNormal) {
  if (hit.face?.normal) {
    out.copy(hit.face.normal);
    tempCollisionNormalMatrix.getNormalMatrix(getWorldCollisionMesh().matrixWorld);
    out.applyMatrix3(tempCollisionNormalMatrix).normalize();
    return out;
  }

  return out.set(0, 1, 0);
}

export function getRockPlatformSupport(worldX, worldZ, feetY = Infinity, velocityY = 0) {
  const descending = velocityY <= 0.45;
  const supportWindow = CONFIG.playerLandSnapHeight + 0.5;
  let bestSupport = null;

  for (const platform of ROCK_PLATFORMS) {
    if (!isPointInsideOrientedEllipse(worldX, worldZ, platform, CONFIG.playerCollisionRadius * 0.34)) continue;
    if (Number.isFinite(feetY) && (!descending || feetY < platform.topY - supportWindow)) continue;

    const rayOriginY = Number.isFinite(feetY)
      ? Math.max(platform.topY + 2.5, feetY + supportWindow + 1.8)
      : platform.topY + 4.5;
    tempSupportRayOrigin.set(worldX, rayOriginY, worldZ);

    const hit = raycastWorldCollision(
      tempSupportRayOrigin,
      tempDown,
      Math.max(4.5, rayOriginY - (platform.topY - 4)),
      0
    );
    if (!hit) continue;

    const normal = getWorldCollisionHitNormal(hit, tempSupportNormal);
    if (normal.y < 0.45) continue;
    if (hit.point.y < platform.topY - 3) continue;

    if (!bestSupport || hit.point.y > bestSupport.y) {
      bestSupport = {
        platform,
        y: hit.point.y,
        normalY: normal.y,
      };
    }
  }

  return bestSupport;
}

function detectRockSurfaceBelow(feetY = player.position.y) {
  if (!getWorldCollisionMesh()?.geometry?.boundsTree) return null;

  tempSupportRayOrigin.set(
    player.position.x,
    feetY + CONFIG.playerGroundSnapEpsilon,
    player.position.z
  );

  const hit = raycastWorldCollision(
    tempSupportRayOrigin,
    tempDown,
    CONFIG.playerGroundSnapEpsilon + 0.05,
    0
  );
  if (!hit) return null;

  const normal = getWorldCollisionHitNormal(hit, tempSupportNormal);
  if (normal.y < 0.45) return null;
  return hit.distance <= CONFIG.playerGroundSnapEpsilon + 0.001 ? hit : null;
}

export function sampleWorldCollisionSupportHeight(worldX, worldZ, feetY = Infinity, velocityY = 0) {
  if (!getWorldCollisionMesh()?.geometry?.boundsTree) return -Infinity;
  const descending = velocityY <= 0.45;
  if (Number.isFinite(feetY) && !descending) return -Infinity;

  const rayOriginY = Number.isFinite(feetY)
    ? feetY + CONFIG.playerLandSnapHeight + 1.6
    : sampleGroundHeight(worldX, worldZ) + CONFIG.playerLandSnapHeight + 3.2;
  tempSupportRayOrigin.set(worldX, rayOriginY, worldZ);

  const hit = raycastWorldCollision(
    tempSupportRayOrigin,
    tempDown,
    CONFIG.playerLandSnapHeight + 3.6,
    0
  );
  if (!hit) return -Infinity;

  const normal = getWorldCollisionHitNormal(hit, tempSupportNormal);
  if (normal.y < 0.52) return -Infinity;
  if (Number.isFinite(feetY) && hit.point.y < feetY - (CONFIG.playerLandSnapHeight + 0.2)) return -Infinity;
  if (Number.isFinite(feetY) && hit.point.y > feetY + (CONFIG.playerLandSnapHeight + 0.55)) return -Infinity;
  return hit.point.y;
}

export function sampleRockPatchSupportHeight(worldX, worldZ, feetY = Infinity, velocityY = 0) {
  const patchY = sampleRockPatchHeight(worldX, worldZ);
  if (patchY === -Infinity) return -Infinity;
  if (velocityY > 0.45) return -Infinity;
  if (!Number.isFinite(feetY)) return patchY;

  const maxStepUp = (CONFIG.playerLandSnapHeight * 0.45) + 0.14;
  const maxDrop = CONFIG.playerLandSnapHeight + 0.9;
  if (patchY > feetY + maxStepUp) return -Infinity;
  if (patchY < feetY - maxDrop) return -Infinity;
  return patchY;
}

export function getPlayerSurfaceType(feetY = player.position.y, velocityY = player.userData.velocity.y) {
  if (onCaladan(player.position.x, player.position.z)) return feetY < CALADAN.seaLevel ? "water" : "rock";
  if (typeof GameWorld !== "undefined" && GameWorld.isOnHeighlinerDeck
      && GameWorld.isOnHeighlinerDeck(player.position.x, feetY, player.position.z)) {
    return "rock";
  }
  if (sampleRockPatchSupportHeight(player.position.x, player.position.z, feetY, velocityY) > -Infinity) {
    return "rock";
  }
  if (GameWorld.isBedrock(terrain, player.position.x, player.position.z)) return "rock";
  if (detectRockSurfaceBelow(feetY)) return "rock";
  return getRockPlatformSupport(player.position.x, player.position.z, feetY, velocityY) ? "rock" : "sand";
}

function resolveCylinderDummyCollision(dummy, velocity) {
  if (!dummy) return;
  // Fade collision out during the death-fall animation instead of vanishing
  // instantly. fade=1 → full collision, fade=0 → pass-through.
  let fade = 1;
  if (dummy.dead) {
    fade = 1 - (dummy.deadFallTimer ?? 0);
    if (fade <= 0.01) return;
  }
  const feetY = player.position.y;
  const bodyHeight = THREE.MathUtils.lerp(
    CONFIG.playerCollisionHeight,
    CONFIG.playerCrouchCollisionHeight,
    player.userData.crouchAmount
  );
  const headY = feetY + bodyHeight;
  const pos = dummy.group.position;
  const colliderRadius = (dummy.colliderRadius ?? 0.72) * fade;
  const colliderHeight = (dummy.colliderHeight ?? 5.5) * fade;
  const bottomY = pos.y;
  const topY = pos.y + colliderHeight;
  if (headY <= bottomY + 0.05 || feetY >= topY - 0.05) return;
  const dx = player.position.x - pos.x;
  const dz = player.position.z - pos.z;
  const minDist = colliderRadius + CONFIG.playerCollisionRadius;
  const distSq = (dx * dx) + (dz * dz);
  if (distSq >= minDist * minDist) return;
  const dist = Math.sqrt(distSq);
  const nx = dist > 0.0001 ? dx / dist : 1;
  const nz = dist > 0.0001 ? dz / dist : 0;
  player.position.x += nx * (minDist - dist);
  player.position.z += nz * (minDist - dist);
  const intoWall = (velocity.x * nx) + (velocity.z * nz);
  if (intoWall < 0) {
    velocity.x -= nx * intoWall;
    velocity.z -= nz * intoWall;
  }
}

export function resolveDummyCollision(velocity) {
  for (const dummy of getAllTrainingDummies()) resolveCylinderDummyCollision(dummy, velocity);
  for (const sd of getShieldedDummies()) resolveCylinderDummyCollision(sd, velocity);
  for (const npc of npcs) resolveCylinderDummyCollision(npc, velocity);
}

function setPlayerCapsule(out = tempPlayerCapsule) {
  const radius = CONFIG.playerCollisionRadius;
  const bodyHeight = THREE.MathUtils.lerp(
    CONFIG.playerCollisionHeight,
    CONFIG.playerCrouchCollisionHeight,
    player.userData.crouchAmount
  );
  const segmentHeight = Math.max(0, bodyHeight - (radius * 2));
  out.radius = radius;
  out.start.set(player.position.x, player.position.y + radius, player.position.z);
  out.end.set(player.position.x, player.position.y + radius + segmentHeight, player.position.z);
  return out;
}

export function intersectWorldCapsule(capsule, out = tempCapsuleHit, margin = 0, mesh = getWorldCollisionMesh()) {
  if (!mesh?.geometry?.boundsTree) return null;

  out.depth = 0;
  out.normal.set(0, 0, 0);

  tempCollisionMatrix.copy(mesh.matrixWorld).invert();
  tempCollisionSegment.start.copy(capsule.start).applyMatrix4(tempCollisionMatrix);
  tempCollisionSegment.end.copy(capsule.end).applyMatrix4(tempCollisionMatrix);

  tempCollisionBox.makeEmpty();
  tempCollisionBox.expandByPoint(tempCollisionSegment.start);
  tempCollisionBox.expandByPoint(tempCollisionSegment.end);
  tempCollisionBox.min.addScalar(-capsule.radius - margin);
  tempCollisionBox.max.addScalar(capsule.radius + margin);

  tempCollisionNormalMatrix.getNormalMatrix(mesh.matrixWorld);
  let foundHit = false;

  mesh.geometry.boundsTree.shapecast({
    intersectsBounds: (box) => box.intersectsBox(tempCollisionBox),
    intersectsTriangle: (triangle) => {
      const distance = triangle.closestPointToSegment(
        tempCollisionSegment,
        tempCollisionTrianglePoint,
        tempCollisionCapsulePoint
      );
      if (distance >= capsule.radius + margin) return false;

      tempCollisionLocalNormal.subVectors(tempCollisionCapsulePoint, tempCollisionTrianglePoint);
      if (tempCollisionLocalNormal.lengthSq() <= 1e-10) {
        triangle.getNormal(tempCollisionLocalNormal);
      } else {
        tempCollisionLocalNormal.normalize();
      }

      tempCollisionWorldNormal.copy(tempCollisionLocalNormal).applyMatrix3(tempCollisionNormalMatrix).normalize();

      // Buried rock bases have no usable underside. The vaulted passages do,
      // and so does the underside of a raised hull.
      const site = terrain.overlook?.site;
      if (mesh === getWorldCollisionMesh() && tempCollisionWorldNormal.y < -0.1 &&
          (!site || !Number.isFinite(insideFloor(site, player.position.x, player.position.z)))) return false;

      // Project wall contacts to horizontal so player is pushed sideways, not floated upward.
      // Only project if the XZ magnitude is large enough — if it's near-zero the normal is
      // almost purely vertical and the floor-contact filter below should handle it instead.
      const side = mesh === getWorldCollisionMesh() ? tempCollisionWorldNormal.y > 0 : tempCollisionWorldNormal.y > -0.6;
      if (side && tempCollisionWorldNormal.y < 0.6) {
        const hLenSq = tempCollisionWorldNormal.x * tempCollisionWorldNormal.x
          + tempCollisionWorldNormal.z * tempCollisionWorldNormal.z;
        if (hLenSq > 1e-6) {
          tempCollisionWorldNormal.y = 0;
          tempCollisionWorldNormal.normalize();
        }
      }

      const depth = capsule.radius - distance;
      // Only the rounded foot can rest on a contact within the extra margin.
      if (depth <= 1e-4 && tempCollisionWorldNormal.y < 0.6) return false;

      if (!foundHit || depth > out.depth) {
        out.depth = depth;
        out.normal.copy(tempCollisionWorldNormal);
        foundHit = true;
      }
      return false;
    },
  });

  return foundHit ? out : null;
}

export function resolveRockCollisions(delta, velocity, onFoot = false) {
  player.userData.collisionNormal.set(0, 0, 0);
  const playerCapsule = setPlayerCapsule(tempPlayerCapsule);
  // A narrow tip can support the capsule even when the ray down its centre
  // misses, or hits one of the steep faces either side of the tip.
  const canStand = onFoot && velocity.y <= 0;
  let supported = false;
  tempCollisionAccumulatedNormal.set(0, 0, 0);

  for (let iteration = 0; iteration < 5; iteration += 1) {
    const hit = intersectWorldCapsule(playerCapsule, tempCapsuleHit, canStand ? 0.025 : 0);
    if (!hit) break;
    if (canStand && hit.normal.y >= 0.6) {
      supported = true;
      if (hit.depth <= 1e-4) break;
      // Step up along the vertical axis. Projecting a landing onto the
      // tangent launches the player sideways off a pointed foothold.
      const lift = (hit.depth + 1e-3) / hit.normal.y;
      player.position.y += lift;
      playerCapsule.start.y += lift;
      playerCapsule.end.y += lift;
      continue;
    }
    if (hit.depth <= 1e-4) break;

    const pushDepth = hit.depth + 1e-3;
    player.position.addScaledVector(hit.normal, pushDepth);
    playerCapsule.start.addScaledVector(hit.normal, pushDepth);
    playerCapsule.end.addScaledVector(hit.normal, pushDepth);
    tempCollisionAccumulatedNormal.add(hit.normal);

    const intoSurface = velocity.dot(hit.normal);
    if (intoSurface < 0) {
      velocity.addScaledVector(hit.normal, -intoSurface);
    }
  }

  player.userData.collisionNormal.copy(tempCollisionAccumulatedNormal).normalize();
  return supported ? player.position.y : -Infinity;
}

// Every craft of one kind shares one rigid mesh. Bake its scale so the same player
// capsule and contact depths work here and on rock. Only the pose changes per craft.
const hullMeshes = new Map();
const hullBounds = new THREE.Box3();
const playerSweep = new THREE.Box3();
const hullStep = new THREE.Vector3();

function getHullMesh(craft) {
  const model = craft.model;
  const key = craft.modelType || "raptor";
  let hullMesh = hullMeshes.get(key);
  if (!hullMesh) {
    // Each rigid part sits directly in the craft's body, so its own matrix places it there.
    const scale = model.group.scale.x;
    const parts = model.hullMeshes.map((part) => {
      part.updateMatrix();
      const flat = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
      return flat.applyMatrix4(part.matrix).getAttribute("position").array;
    });
    const positions = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let offset = 0;
    for (const p of parts) { positions.set(p, offset); offset += p.length; }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.scale(scale, scale, scale);
    geometry.computeBoundingBox();
    geometry.boundsTree = new MeshBVH(geometry);
    geometry.computeBoundingSphere();
    hullMesh = {
      geometry,
      matrixWorld: new THREE.Matrix4(),
      reach: geometry.boundingSphere.radius + geometry.boundingSphere.center.length(),
    };
    hullMeshes.set(key, hullMesh);
  }
  const body = model.hullMeshes[0].parent;
  body.updateWorldMatrix(true, false);
  hullMesh.matrixWorld.extractRotation(body.matrixWorld).copyPosition(body.matrixWorld);
  return hullMesh;
}

// Reproject a foot contact, in game units, onto this client's rigid body.
// This keeps a remote walker from trailing a rising hull between updates.
export function raptorFootPosition(crafts, support, out) {
  const craft = crafts.find(c => c.id === support.id && !c.down);
  if (!craft) return false;
  out.copy(support).applyMatrix4(getHullMesh(craft).matrixWorld);
  return true;
}

const lastFoot = new THREE.Vector3();
const footDelta = new THREE.Vector3();
const carryVelocity = new THREE.Vector3();
const hullStart = new THREE.Vector3();
const hullContact = { craft: null, y: -Infinity };

export function carryOnRaptor(crafts, delta) {
  const { position, userData: data } = player;
  if (!data.raptorSupport || delta <= 0) return;
  // A respawn or server correction breaks contact. Never follow a craft
  // teleported to its pad when its pilot leaves.
  if (position.distanceToSquared(lastFoot) > 0.25) {
    data.raptorSupport = null;
    return;
  }
  if (!raptorFootPosition(crafts, data.raptorSupport, footDelta) ||
      footDelta.sub(lastFoot).length() > 5 + 115 * delta) return;
  // The roof pushes up directly. Friction can only accelerate loose feet
  // so fast, so a hard launch moves the deck out from under them.
  position.y += footDelta.y;
  const dx = footDelta.x / delta - carryVelocity.x;
  const dz = footDelta.z / delta - carryVelocity.z;
  const grip = Math.min(1, 24 * delta / Math.max(1e-6, Math.hypot(dx, dz)));
  carryVelocity.x += dx * grip;
  carryVelocity.z += dz * grip;
  const limit = Math.min(1, CONFIG.raptorFootGripSpeed / Math.max(1e-6, Math.hypot(carryVelocity.x, carryVelocity.z)));
  carryVelocity.x *= limit;
  carryVelocity.z *= limit;
  position.x += carryVelocity.x * delta;
  position.z += carryVelocity.z * delta;
}

// Recheck the actual contact every step. A jump or a walk off the edge
// inherits the motion once, then goes back to ordinary airborne physics.
export function updateRaptorSupport(standingCraft) {
  const { position, userData: data } = player;
  const previous = data.raptorSupport;
  if (standingCraft) {
    if (previous?.id !== standingCraft.id) carryVelocity.set(0, 0, 0);
    carryVelocity.y = standingCraft.hullVy;
    const pose = getHullMesh(standingCraft).matrixWorld;
    lastFoot.copy(position);
    footDelta.copy(position).applyMatrix4(tempCollisionMatrix.copy(pose).invert());
    const { x, y, z } = footDelta;
    data.raptorSupport = { id: standingCraft.id, x, y, z };
    data.raptorContact = true;
    return false;
  }
  data.raptorSupport = null;
  if (!previous || data.grounded) return false;
  data.velocity.add(carryVelocity);
  return Math.hypot(carryVelocity.x, carryVelocity.z) > 0.5;
}

export function raycastHull(craft, origin, direction, limit) {
  return raycastCollider(getHullMesh(craft), origin, direction, limit);
}

// The camera shares the walkable geometry. Combat uses flight.hitTest.
export function raptorObstruction(crafts, origin, direction, limit) {
  let nearest = Infinity;
  for (const craft of crafts) {
    if (craft.down) continue;
    const reach = hullMeshes.get(craft.modelType || "raptor")?.reach;
    if (reach && origin.distanceToSquared(craft.model.group.position) > (limit + reach) ** 2) continue;
    const hit = raycastHull(craft, origin, direction, limit);
    if (hit) nearest = Math.min(nearest, hit.distance);
  }
  return nearest;
}

// Run during movement, before grounding and fall damage. Substep only near
// a hull, so even a fast descent cannot skip a thin canopy or engine cover.
export function resolveRaptorCollisions(crafts, start, velocity, delta) {
  const pos = player.position;
  const data = player.userData;
  const height = THREE.MathUtils.lerp(CONFIG.playerCollisionHeight, CONFIG.playerCrouchCollisionHeight, data.crouchAmount);
  data.raptorContact = false;
  hullContact.craft = null;
  hullContact.y = -Infinity;
  playerSweep.set(start, start).expandByPoint(pos);
  playerSweep.max.y += height;
  playerSweep.expandByScalar(CONFIG.playerCollisionRadius);
  for (const craft of crafts) {
    const origin = craft.model.group.position;
    const dy = origin.y - (craft.lastHullY ?? origin.y);
    craft.lastHullY = origin.y;
    // Estimate the actual climb rate across network updates. Ignore a
    // trip back to the pad and keep cosmetic wing bob out of fall damage.
    const moving = !craft.down && craft.occupant && delta > 0 && Math.abs(dy) < 5 + 22 * delta;
    craft.hullVy = moving
      ? THREE.MathUtils.clamp(THREE.MathUtils.damp(craft.hullVy || 0, dy / delta, 10, delta), -18, 25) : 0;
    const reach = hullMeshes.get(craft.modelType || "raptor")?.reach;
    if (craft.down || (reach && playerSweep.distanceToPoint(origin) > reach)) continue;
    const mesh = getHullMesh(craft);
    hullBounds.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
    if (!playerSweep.intersectsBox(hullBounds)) continue;

    const landed = craft.mode === "landed";
    let surfaceY = -Infinity;
    // Sweep relative to the rising roof. A jumper can be caught while
    // still moving upward in world space. A supported foot already moved.
    hullStart.copy(start);
    if (moving && !data.grounded && !data.raptorSupport) hullStart.y += dy;
    const steps = Math.max(1, Math.ceil(hullStart.distanceTo(pos) / (CONFIG.playerCollisionRadius * 0.5)));
    hullStep.subVectors(pos, hullStart).divideScalar(steps);
    const canStand = velocity.y <= 0 || hullStep.y < 0;
    pos.copy(hullStart);
    for (let i = 0; i < steps; i++) {
      pos.add(hullStep);
      const follow = canStand && (data.grounded || surfaceY > -Infinity);
      surfaceY = -Infinity;
      for (let pass = 0; pass < 5; pass++) {
        const hit = intersectWorldCapsule(setPlayerCapsule(), tempCapsuleHit,
          follow ? CONFIG.playerGroundSnapEpsilon : 0, mesh);
        if (!hit) break;
        const { normal, depth } = hit;
        if (normal.y >= 0.6) {
          if (!canStand) break;
          pos.y += (depth + 0.001) / normal.y;
          surfaceY = pos.y;
          hullStep.y = 0;
          if (depth <= 0.001) break;
          continue;
        }
        if (depth <= 0.0001) break;
        if (normal.y < 0) {
          if (velocity.y > 0) {
            pos.y -= depth / -normal.y;
            hullStep.y = velocity.y = 0;
          }
          break;
        }
        pos.addScaledVector(normal, depth + 0.001);
        const into = velocity.dot(normal);
        if (into < 0) velocity.addScaledVector(normal, -into);
        if (landed && velocity.y >= -CONFIG.safeFallSpeed) {
          data.collisionNormal.copy(normal);
          data.raptorContact = true;
        }
      }
    }
    if (surfaceY > hullContact.y) {
      hullContact.y = surfaceY;
      hullContact.craft = craft;
    }
  }
  return hullContact;
}
