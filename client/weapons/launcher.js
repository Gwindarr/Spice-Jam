import { state } from "../state.js";
import { emitNoiseImpulse } from "../worms/noise.js";
import { broadcastWormRadio } from "../worms/worm.js";

export function canFire() {
  if (!state.rockets) {
    broadcastWormRadio("Out of rockets · Deposit spice to refill");
    return false;
  }
  if (performance.now() < state.nextRocketAt) return false;
  return true;
}

export function fire(origin, direction, ordnance) {
  state.rockets--;
  state.nextRocketAt = performance.now() + state.launcher.interval * 1000;
  ordnance.fireOnFoot(origin, direction, state.launcher.kind);
  emitNoiseImpulse(0.65);
}
