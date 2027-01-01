import { maxBoatSpeed, boatDraft } from "../../../shared/caladan/boats.js";
import { MathUtils, Vector3 } from "three";

const { sin, cos } = Math;
const desired = new Vector3();

export function steerBoat(rate, rudder, speed, dt) {
  const high = MathUtils.smoothstep(speed, 30, maxBoatSpeed);
  return MathUtils.damp(rate, -rudder * 1.64 * (1 - .26 * high), 8, dt);
}

export function driveBoat(dt, boat, island, p, v, yaw, forward, boost, cruise = 43, limit, impact) {
  const speed = forward * (forward < 0 ? 15 : boost ? maxBoatSpeed : cruise);
  desired.set(-sin(yaw) * speed, 0, -cos(yaw) * speed);
  const reversing = desired.dot(v) < 0;
  if (!boat.airborne) v.lerp(desired, 1 - Math.exp(-(reversing ? 5.8 : forward ? 3.4 : 1.8) * dt));
  limit?.(p, v);
  // Test the bow and both chines so the boat can reverse off a shoal.
  const dx = v.x * dt,
    dz = v.z * dt;
  for (const side of [-3.6, 0, 3.6]) {
    const reach = forward < 0 ? -9 : 9;
    const x = p.x + dx - sin(yaw) * reach + cos(yaw) * side;
    const z = p.z + dz - cos(yaw) * reach - sin(yaw) * side;
    if (island.ground(x, z, 2) > boatDraft) {
      impact?.(v.length());
      v.set(0, 0, 0);
      return;
    }
  }
  p.x += dx;
  p.z += dz;
}
