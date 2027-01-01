// Practice enemies live only on the viewing client, even in an online game.
// Sweep each segment of an accepted round once. Never send a hit to the
// server or change its resolution of players, vehicles, or map geometry.
import * as THREE from "three";
import { bodyCenter } from "../player/player-model.js";
import { remotePlayers } from "../state.js";
import { sampleGroundHeight } from "../world/arrakis/terrain.js";

export function checkRifleSegment(item, end, targets, obstacle) {
  const start = item.rifleStart;
  const direction = new THREE.Vector3().subVectors(end, start);
  // A late server impact can be behind the locally extrapolated round.
  if (!(direction.dot(item.p.d) > 0)) return null;
  const distance = direction.length();
  const round = { ...item.p, ...start, d: direction.divideScalar(distance) };
  const center = new THREE.Vector3();
  for (const [id, rp] of remotePlayers) {
    if (rp.dead || rp.data.vehicle) continue;
    targets.push({ id, ...bodyCenter(rp.mesh, center) });
  }
  const { hit, blocked, contact } = ThopterKit.trace(round, distance, targets, sampleGroundHeight, obstacle);
  if (hit || blocked) item.rifleStart = null;
  else start.copy(end);
  return hit?.dummy ? { round, hit, contact } : null;
}
