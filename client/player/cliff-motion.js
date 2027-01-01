// The atlas is a height field. Unlike a mesh collider, it also reports a
// "floor" halfway up a near-vertical face. Classify it before either ground
// snap or the buried-player correction can turn it into a walking surface.
import * as THREE from "three";
import { CLIMB } from "./climbing.js";
import { CONFIG } from "../config.js";
import { wallHeight } from "../world/arrakis/sietch-site.js";

const surface = {};
const face = new THREE.Vector3();
const footing = new THREE.Vector3();

function steep(terrain, x, z, y) {
  const h = wallHeight;
  face.set(h(terrain, x - 0.5, z, undefined, y) - h(terrain, x + 0.5, z, undefined, y), 1,
    h(terrain, x, z - 0.5, undefined, y) - h(terrain, x, z + 0.5, undefined, y)).normalize();
  return face.y < CLIMB.wallNormalY;
}

// Move along the rock at the climber's vertical speed. On a sloping wall
// the feet have to move horizontally too. Remove the mesh contact pressure
// from the lateral input, keeping the sideways component.
function moveOnFace(terrain, start, pos, velocity, climb, dt) {
  const run = Math.hypot(face.x, face.z);
  const nx = face.x / run, nz = face.z / run;
  const across = nx * climb.moveZ - nz * climb.moveX;
  const down = -velocity.y * face.y / run;
  velocity.x = nx * down - nz * across;
  velocity.z = nz * down + nx * across;
  pos.copy(start).addScaledVector(velocity, dt);
  pos.y = wallHeight(terrain, pos.x, pos.z, undefined, pos.y);
}

// Return true while the terrain is a side contact, never standing support.
// The existing climb controller owns grip, leap, fatigue and the lift belt.
export function resolveCliff(terrain, player, start, walking, lowering, climbing, climb, dt) {
  const pos = player.position;
  const data = player.userData;
  const { velocity, collisionNormal } = data;
  const previous = data.cliff;
  data.cliff = null;
  if (Math.max(Math.abs(pos.x), Math.abs(pos.z)) <= GameWorld.Atlas.CORE / 2) return false;

  const height = wallHeight;
  let ground = height(terrain, pos.x, pos.z, surface, pos.y);
  if (surface.cliff < 0.54) return false;
  if (previous === "grip" && climbing.state.mode === "hands" && steep(terrain, start.x, start.z, start.y)) {
    moveOnFace(terrain, start, pos, velocity, climb, dt);
    if (!steep(terrain, pos.x, pos.z, pos.y)) {
      climbing.state.mode = "none";
      velocity.y = 0;
      return false;
    }
    collisionNormal.copy(face);
    data.cliff = "grip";
    return true;
  }

  if (walking && (previous === "edge" || previous === "wall") && start.equals(pos)) {
    data.cliff = previous;
    return false;
  }
  if (walking) {
    // Sweep the step so a sprint or a slow frame cannot skip over a lip.
    const steps = Math.max(1, Math.ceil(start.distanceTo(pos) / 0.35));
    for (let i = 1; i <= steps; i++) {
      footing.lerpVectors(start, pos, i / steps);
      if (!steep(terrain, footing.x, footing.z, footing.y)) continue;
      const descending = (pos.x - start.x) * face.x + (pos.z - start.z) * face.z > 0;
      velocity.set(0, 0, 0);
      if (descending && lowering && climbing.state.cooldown <= 0 && climbing.state.energy > 0.05) {
        pos.copy(footing);
        pos.y = height(terrain, pos.x, pos.z, undefined, pos.y);
        collisionNormal.copy(face);
        data.cliff = "grip";
        data.coyoteTimer = 0;
        return true;
      }
      if (steep(terrain, start.x, start.z, start.y)) {
        // A map visit can place the player directly on a cliff.
        pos.copy(start);
        ground = height(terrain, pos.x, pos.z, undefined, pos.y);
        break;
      }
      pos.copy(start);
      data.cliff = descending ? "edge" : "wall";
      return false;
    }
    // Follow walkable rock even when a long frame puts the next step
    // beyond the ordinary ground snap distance.
    if (!steep(terrain, pos.x, pos.z, pos.y)) {
      pos.y = ground;
      return false;
    }
  }

  if (pos.y > ground + CONFIG.playerGroundSnapEpsilon || !steep(terrain, pos.x, pos.z, pos.y)) return false;
  // Slide an airborne body out along the horizontal normal. Keep vertical
  // momentum for the real landing. A fast fall cannot be reset by brushing
  // a wall, and a leap away from it must not immediately catch again.
  for (let i = 0; i < 5 && ground > pos.y + 0.001; i++) {
    const push = (ground - pos.y) * face.y / (1 - face.y * face.y);
    pos.x += face.x * push;
    pos.z += face.z * push;
    ground = height(terrain, pos.x, pos.z, undefined, pos.y);
    if (!steep(terrain, pos.x, pos.z, pos.y)) return false;
  }
  const into = velocity.x * face.x + velocity.z * face.z;
  if (into <= 0 && velocity.y >= -CONFIG.safeFallSpeed && pos.y <= ground + CONFIG.playerGroundSnapEpsilon) {
    collisionNormal.copy(face);
    data.cliff = "grip";
  }
  if (into < 0) {
    velocity.x -= face.x * into / (1 - face.y * face.y);
    velocity.z -= face.z * into / (1 - face.y * face.y);
  }
  return true;
}
