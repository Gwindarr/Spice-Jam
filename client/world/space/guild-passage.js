import { passage } from "../../../shared/caladan/passage.js";
import { caladan, onCaladan } from "../planets.js";

// Both ships have the same cargo, ramp and tunnel. Reuse the collider
// geometry with the second ship's transform when the static BVH is built.
export function guildColliders(hull) {
  const { x, z, yaw } = GameWorld.CALADAN_SHIP;
  const other = hull.clone();
  other.position.set(x, hull.position.y, z);
  other.rotation.y = yaw;
  return [hull, other];
}

// Load the destination before asking the server to move us. The fold never
// replaces the scene, socket, team or player, even when going on foot.
export function createGuildPassage({ mp, solo, player, camera, flight, loadCaladan, isDown,
  foldGlider, climbing, syncMobileLookFromCamera, updateCameraRig }) {
  let loading;
  function prepare() {
    // Record a failed preload immediately so a slow download cannot produce
    // an unhandled rejection between departure and the peak of the flash.
    loading = loadCaladan(!solo || !flight.isLighter).then(() => true, (error) => {
      console.warn("Could not load Caladan", error);
      return false;
    });
    return loading;
  }
  function destination() {
    if (isDown() || player.userData.sailing || flight.passenger) return null;
    return passage(GameWorld, caladan.world?.harbour, player.position,
      flight.piloting ? flight.modelType : null, flight.mode);
  }
  async function arrive(to) {
    if (to === "caladan" && !(await loading)) return false;
    let point = destination();
    if (point?.to !== to) return false;
    if (!solo) {
      if (!mp.connected) return false;
      // Only a server acknowledgement can move an online player.
      const id = mp.socket.id;
      mp.loadingPlanet = true;
      try {
        const reply = await mp.socket.timeout(8000).emitWithAck("guildPassage", { to });
        if (mp.socket.id !== id || reply?.arrival?.to !== to) return false;
        point = reply.arrival;
        flight.applyState(reply.raptors);
        caladan.world.transport.applyState(reply.boats);
      } finally {
        if (mp.socket.id === id) mp.loadingPlanet = false;
      }
    }
    foldGlider();
    climbing.reset();
    if (point.mode) {
      flight.foldLighter(point);
    } else {
      player.position.set(point.x, point.y, point.z);
      player.rotation.y = point.yaw;
      player.userData.velocity.set(0, 0, 0);
      Object.assign(player.userData, { grounded: true, swimming: false, shore: null, jumpBuffer: 0,
        raptorSupport: null, raptorContact: false, coyoteTimer: 0 });
    }
    camera.rotation.set(point.mode ? -.084 : -.12, point.yaw + Math.PI, 0, "YXZ");
    syncMobileLookFromCamera();
    updateCameraRig(1);
    return true;
  }
  const outbound = [{
    label: "CALADAN · WESTERN ARCHIPELAGO", name: "CALADAN", prepare,
    arrive: () => arrive("caladan"),
  }];
  const inbound = [{
    label: "ARRAKIS · ARRAKEEN ORBIT", name: "ARRAKIS · ARRAKEEN ORBIT",
    arrive: () => arrive("arrakis"),
  }];
  return {
    routes(overseas) {
      if (!solo && !mp.connected) return null;
      return overseas ? destination() ? inbound : null : outbound;
    },
    // A reconnect may resume at the harbour before the first fold on this page.
    prepareSpawn(spawn) {
      return onCaladan(spawn.x, spawn.z) ? prepare() : null;
    },
  };
}
