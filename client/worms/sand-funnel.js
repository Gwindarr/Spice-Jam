// Sand moves under a runner's feet. Keep it separate from walking velocity so a
// jump carries the speed the player built up and landing picks up the flow again.
import { CONFIG, IS_MOBILE } from "../config.js";
import { mp, state } from "../state.js";
import { getSurfaceType, sampleGroundHeight } from "../world/arrakis/terrain.js";
import { wormRecords } from "./worm-fleet.js";

let dustFX, player;
export function configureSandFunnel(dependencies) {
  ({ dustFX, player } = dependencies);
}

export function carryOnSand(delta) {
  if (!player.userData.grounded || state.surfaceType !== "sand") return;
  const p = player.position;
  // A warning moves while the worm is tracking its target. Use the same
  // target as the visible rings and do not stack overlapping currents.
  let target = state.wormTarget, speed = 0;
  if (mp.connected) {
    for (const r of wormRecords()) {
      if (r.phase !== "warning" && r.phase !== "breach") continue;
      const distance = Math.hypot(r.target.x - p.x, r.target.z - p.z);
      const flow = GameWorld.wormSandSpeed(distance, r.size, r.phase, r.timer, CONFIG);
      if (flow > speed) { speed = flow; target = r.target; }
    }
  } else if (state.wormPhase === "warning" || state.wormPhase === "breach") {
    const distance = Math.hypot(target.x - p.x, target.z - p.z);
    speed = GameWorld.wormSandSpeed(distance, 1, state.wormPhase, state.wormTimer, CONFIG);
  }
  if (speed <= 0) return;
  const dx = target.x - p.x, dz = target.z - p.z;
  const fraction = Math.min(1, speed * delta / Math.max(0.001, Math.hypot(dx, dz)));
  p.x += dx * fraction;
  p.z += dz * fraction;
}

// Low streams of grains show which way to run even when the mouth is off screen.
export function drawSandFlow(origin, size, phase, timer, delta) {
  if (phase !== "warning" && phase !== "breach") return;
  if (player.position.distanceToSquared(origin) > 360 * 360) return;
  const count = Math.floor((IS_MOBILE ? 85 : 190) * delta + Math.random());
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * 2 * Math.PI;
    const radius = (0.16 + Math.random() * 0.84) * CONFIG.wormPullRadius * size;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const x = origin.x + dx * radius, z = origin.z + dz * radius;
    if (getSurfaceType(x, z) !== "sand") continue;
    const speed = GameWorld.wormSandSpeed(radius, size, phase, timer, CONFIG);
    const y = sampleGroundHeight(x, z);
    const slope = sampleGroundHeight(x - dx * 3, z - dz * 3) - y;
    dustFX.emit(x, y + 0.4, z, -dx * speed, 1 + slope * speed / 3, -dz * speed,
      { size: 1.5 + Math.random() * 2, grow: 6, life: 0.52, alpha: 0.47, drag: 0.25, gravity: 3 });
  }
}
