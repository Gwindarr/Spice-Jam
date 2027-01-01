import { state } from "../state.js";
import { emitNoiseImpulse } from "../worms/noise.js";
import { broadcastWormRadio } from "../worms/worm.js";

export function canFire() {
  if (!state.rifleAmmo) {
    broadcastWormRadio("Rifle empty · Deposit spice to refill");
    return false;
  }
  if (performance.now() < state.nextRifleAt) return false;
  return true;
}

export function fire(origin, direction, ordnance) {
  state.rifleAmmo--;
  state.nextRifleAt = performance.now() + ThopterKit.rifle.interval * 1000 + 25; // a little over the server's own count
  ordnance.fireOnFoot(origin, direction, "rifle");
  emitNoiseImpulse(0.25);
}
