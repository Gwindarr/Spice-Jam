import { nearbyLedge, shoreSpeed } from "../../shared/caladan/shore.js";
import { MathUtils } from "three";
import { CALADAN, caladan, caladanGround, onCaladan } from "../world/planets.js";

export function seaHeight(x, z) {
  return caladan.world && onCaladan(x, z) ? caladan.world.wave(x, z) : -Infinity;
}

// Enter the water before solid-ground landing damage and stride audio are evaluated.
// Keep the boots below the moving surface, with the head clear of the chop.
export function floatPlayer(player, dt) {
  const p = player.position, d = player.userData;
  const level = seaHeight(p.x, p.z) + CALADAN.waterline;
  if (caladanGround(p.x, p.z, p.y) >= CALADAN.waterline ||
      (!d.swimming && (p.y > Math.max(level, CALADAN.waterline + .45) || d.velocity.y > 0))) return false;
  p.y = d.swimming ? MathUtils.damp(p.y, level, 12, dt) : level;
  d.velocity.y = 0;
  d.grounded = false;
  d.coyoteTimer = d.jumpBuffer = 0;
  d.wormDrop = false;
  return true;
}

// Catch a nearby quay or rock lip, climb up the face, then pull over the edge.
export function climbOut(player, camera, held, dt) {
  const p = player.position, d = player.userData;
  if (!d.shore && d.swimming && held) {
    const yaw = camera.rotation.y;
    d.shore = nearbyLedge(caladanGround, p.x, p.z, p.y, caladan.world.harbour.deck + 1, yaw);
    if (d.shore) {
      player.rotation.y = yaw + Math.PI;
      d.swimming = false;
    }
  }
  if (!d.shore) return false;
  d.velocity.set(0, 0, 0);
  d.jumpBuffer = 0;
  d.grounded = false;
  p.y = Math.min(d.shore.y, p.y + shoreSpeed * dt);
  if (p.y === d.shore.y) {
    const t = Math.min(1, 7 * dt / Math.max(.001, Math.hypot(d.shore.x - p.x, d.shore.z - p.z)));
    p.x += (d.shore.x - p.x) * t;
    p.z += (d.shore.z - p.z) * t;
    if (t === 1) {
      d.shore = null;
      d.grounded = true;
    }
  }
  return true;
}
