import * as THREE from "three";
import { CALADAN } from "../planets.js";
import { createBoat } from "./caladan-boats.js";
import { createShipping } from "./caladan-trade.js";
import { driveBoat, steerBoat } from "./boat-motion.js";

export function createHarbourTransport(surface, island, flight, directStart) {
  const { harbour, cove } = island;
  const { pad, arrival } = harbour;
  const park = (id, model, x, z, yaw) =>
    flight.parkLocal({ id: "caladan-" + id, model, x: CALADAN.x + x, z: CALADAN.z + z, yaw });
  // A ship coming through the Guild already has its own Lighter.
  if (directStart) park("lighter", "lighter", pad.x, pad.z, harbour.orientation);
  park("harbour", "raptor", arrival.x - 21, pad.z, Math.PI);
  park("cove", "dragonfly-solo", cove.pad.x, cove.pad.z, 0);

  const shipping = createShipping(surface);
  const local = new THREE.Vector3();
  function moor(p, yaw) {
    const boat = createBoat("patrol");
    surface.add(boat.group);
    return { boat, p, v: new THREE.Vector3(), yaw, helm: 0 };
  }
  const boats = [moor(new THREE.Vector3(pad.x + 48, 2, pad.z + 32), -Math.PI / 2), moor(cove.berth.clone(), cove.seaward)];
  let aboard = null;
  function update(dt, time, eye) {
    shipping.update(dt, time, 0, eye, false);
    for (const b of boats) {
      b.boat.update(dt, time, 0, b.p, b.yaw + Math.PI, b.v.length(), 0, -b.helm * .16);
    }
  }
  function step(dt, player, camera, keys, stick, active, interact) {
    const d = player.userData;
    local.copy(player.position);
    local.x -= CALADAN.x;
    local.z -= CALADAN.z;
    if (!aboard) {
      if (d.shore || (!d.grounded && !d.swimming)) return false;
      const near = boats.find(b => local.distanceTo(b.p) <= 18 ||
        (harbour.onApron(local.x, local.z) && local.y === harbour.deck &&
         Math.hypot(local.x - b.p.x, local.z - b.p.z) < 24));
      if (!near) return false;
      if (!interact) {
        flight.say("E · Board patrol boat", .12);
        return false;
      }
      aboard = near;
      camera.rotation.set(-.16, near.yaw, 0, "YXZ");
      d.grounded = d.swimming = false;
      d.velocity.set(0, 0, 0);
      d.jumpBuffer = d.coyoteTimer = 0;
      d.sailing = true;
    } else if (interact) {
      const { p, yaw, v } = aboard;
      v.set(0, 0, 0);
      aboard.helm = 0;
      for (const side of [1, -1]) {
        const x = p.x + side * 7 * Math.cos(yaw), z = p.z - side * 7 * Math.sin(yaw);
        if (island.ground(x, z, 2) < 1) {
          player.position.set(x + CALADAN.x, 1, z + CALADAN.z);
          break;
        }
      }
      aboard = null;
      d.sailing = false;
      return true;
    }
    const b = aboard;
    const rudder = active ? THREE.MathUtils.clamp(Number(keys.KeyD) - Number(keys.KeyA) + (stick?.moveX || 0), -1, 1) : 0;
    const forward = active ? THREE.MathUtils.clamp(Number(keys.KeyW) - Number(keys.KeyS) + (stick?.moveY || 0), -1, 1) : 0;
    b.helm = steerBoat(b.helm, rudder, b.v.length(), dt);
    b.yaw += b.helm * dt;
    camera.rotation.y += b.helm * dt;
    driveBoat(dt, b.boat, island, b.p, b.v, b.yaw, forward, keys.Shift || stick?.boost);
    const radius = Math.hypot(b.p.x, b.p.z);
    if (radius > CALADAN.radius - 12) {
      b.p.x *= (CALADAN.radius - 12) / radius;
      b.p.z *= (CALADAN.radius - 12) / radius;
      b.v.set(0, 0, 0);
    }
    player.position.set(b.p.x + CALADAN.x, b.boat.height + 2, b.p.z + CALADAN.z);
    player.rotation.y = b.yaw + Math.PI;
    flight.say("Patrol boat · W/S throttle · A/D steer · E disembark", .12);
    return true;
  }
  return { update, step, boats };
}
