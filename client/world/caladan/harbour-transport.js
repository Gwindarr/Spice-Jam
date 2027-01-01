import { airfield } from "../../../shared/caladan/passage.js";
import * as THREE from "three";
import { canBoard, disembark, moorings, maxBoatSpeed } from "../../../shared/caladan/boats.js";
import { remotePlayers } from "../../state.js";
import { CALADAN } from "../planets.js";
import { createBoat } from "./caladan-boats.js";
import { createShipping } from "./caladan-trade.js";
import { driveBoat, steerBoat } from "./boat-motion.js";

export function createHarbourTransport(surface, island, flight, directStart, mp) {
  const { harbour } = island;
  for (const spot of airfield(GameWorld, island)) {
    if (directStart || spot.model !== "lighter") flight.addPad(spot);
  }

  const shipping = createShipping(surface);
  const local = new THREE.Vector3();
  const boats = moorings(island).map(({ id, x, z, yaw }) => {
    const boat = createBoat("patrol");
    surface.add(boat.group);
    return { id, boat, p: new THREE.Vector3(x, 2, z), v: new THREE.Vector3(), yaw, helm: 0, occupant: null };
  });
  let aboard = null, pending = false;
  function applyState(list) {
    for (const data of list || []) {
      const b = boats.find(b => b.id === data.id);
      if (!b) continue;
      b.occupant = data.occupant;
      if (b === aboard && data.occupant === mp.socket?.id) continue;
      b.p.set(data.x, 2, data.z);
      b.v.set(0, 0, 0);
      b.yaw = data.yaw;
      b.helm = 0;
    }
  }
  function correct({ x, z }) {
    if (!aboard) return;
    aboard.p.set(x - CALADAN.x, 2, z - CALADAN.z);
    aboard.v.set(0, 0, 0);
  }
  function takeHelm(b, player, camera) {
    const d = player.userData;
    aboard = b;
    camera.rotation.set(-.16, b.yaw, 0, "YXZ");
    d.grounded = d.swimming = false;
    d.velocity.set(0, 0, 0);
    d.jumpBuffer = d.coyoteTimer = 0;
    d.sailing = true;
    d.boatId = b.id;
  }
  function leave(player) {
    aboard?.v.set(0, 0, 0);
    if (aboard) aboard.helm = 0;
    aboard = null;
    player.userData.boatId = null;
    player.userData.sailing = false;
  }
  async function requestSeat(b, player, camera) {
    pending = true;
    try {
      const reply = await mp.socket.timeout(4000).emitWithAck("boatSeat", { id: b?.id ?? null });
      if (!reply) return flight.say("Boat unavailable", 1.5);
      if (b) takeHelm(b, player, camera);
      else leave(player);
      player.position.set(reply.x, reply.y, reply.z);
      player.rotation.y = reply.rotY;
    } catch {
      flight.say("Boat connection lost", 1.5);
    } finally {
      pending = false;
    }
  }
  function update(dt, time, eye) {
    shipping.update(dt, time, 0, eye, false);
    for (const b of boats) {
      const helm = b.occupant && remotePlayers.get(b.occupant);
      if (helm?.data.boatId === b.id) {
        const { x, z } = helm.mesh.position;
        b.v.set(x - CALADAN.x - b.p.x, 0, z - CALADAN.z - b.p.z).divideScalar(Math.max(.001, dt)).clampLength(0, maxBoatSpeed);
        b.p.set(x - CALADAN.x, 2, z - CALADAN.z);
        b.yaw = helm.mesh.rotation.y - Math.PI;
      }
      b.boat.update(dt, time, 0, b.p, b.yaw + Math.PI, b.v.length(), 0, -b.helm * .16);
    }
  }
  function step(dt, player, camera, keys, stick, active, interact) {
    const d = player.userData;
    if (pending) return true;
    if (aboard && !d.sailing) leave(player);
    if (!aboard) {
      if (d.shore || (!d.grounded && !d.swimming)) return false;
      local.copy(player.position);
      local.x -= CALADAN.x;
      local.z -= CALADAN.z;
      const near = boats.find(b => !b.occupant && canBoard(harbour, local, b.p));
      if (!near) return false;
      if (!interact) {
        flight.say("E · Board patrol boat", .12);
        return false;
      }
      if (mp.connected) {
        requestSeat(near, player, camera);
        return true;
      }
      takeHelm(near, player, camera);
    } else if (interact) {
      if (mp.connected) requestSeat(null, player, camera);
      else {
        const exit = disembark(island.ground, aboard.p, aboard.yaw);
        player.position.set(exit.x + CALADAN.x, exit.y, exit.z + CALADAN.z);
        leave(player);
      }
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
  return { update, step, boats, applyState, correct, leave };
}
