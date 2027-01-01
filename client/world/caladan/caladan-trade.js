import * as THREE from "three";
import { createBoat } from "./caladan-boats.js";
import { escapeRoute, raids } from "../../../shared/caladan/routes.js";

const saveKey = (kind) => "caladan.shipping." + kind;

// Slow a direct approach without deflecting the bow sideways. A glancing
// contact can slide along the hull, and reversing always clears it.
export function slowAlongside(p, v, ship, clearance) {
  const dx = ship.x - p.x,
    dz = ship.z - p.z;
  const distance = Math.hypot(dx, dz);
  if (!distance || distance > clearance + 35) return;
  const closing = (v.x * dx + v.z * dz) / distance;
  const brake = Math.max(0, closing - 2 * Math.max(0, distance - clearance));
  if (closing > 0.8 * v.length()) {
    v.multiplyScalar(1 - brake / closing);
    return;
  }
  v.x -= (brake * dx) / distance;
  v.z -= (brake * dz) / distance;
}

// Each recovered shipment puts a real supply ship back on its route.
// Ships wait for a nearby pilot so they can stop alongside and take on fuel.
export function createShipping(scene) {
  const fleet = new Map();
  const tangent = new THREE.Vector3();
  function add(kind, progress) {
    const ship = createBoat("freighter");
    scene.add(ship.group);
    ship.group.visible = false;
    const lane = escapeRoute(kind, true);
    const fraction = THREE.MathUtils.clamp(progress, 0.045, 0.955);
    const entry = { ship, lane, kind, position: lane.getPointAt(fraction), fraction, direction: 1 };
    entry.position.y = 2;
    fleet.set(kind, entry);
  }
  for (const kind of Object.keys(raids)) {
    try {
      if (localStorage.getItem(saveKey(kind)) === "open") add(kind, 0.12);
    } catch {
      /* Storage can be unavailable in private browsing. */
    }
  }
  let nearest = null;
  return {
    has(kind) {
      return fleet.has(kind);
    },
    get count() {
      return fleet.size;
    },
    get nearest() {
      return nearest;
    },
    open(kind, progress) {
      if (fleet.has(kind)) return;
      // On the first rescue, the relief ship arrives just up the channel.
      add(kind, progress > 0.9 ? progress - 0.04 : progress + 0.04);
      try {
        localStorage.setItem(saveKey(kind), "open");
      } catch {
        /* Keep it open for this visit. */
      }
    },
    launch(kind, p) {
      const { lane, fraction, direction } = fleet.get(kind);
      const start = fraction + direction * 0.014;
      lane.getPointAt(start, p);
      lane.getTangentAt(start, tangent).multiplyScalar(direction);
      return Math.atan2(-tangent.x, -tangent.z);
    },
    update(dt, time, weather, p, patrolling) {
      nearest = null;
      let closest = 1850;
      for (const entry of fleet.values()) {
        const { ship, lane, position } = entry;
        const distance = p.distanceTo(position);
        const speed = 10 * THREE.MathUtils.smoothstep(distance, 88, 160);
        entry.fraction += (dt * entry.direction * speed) / lane.getLength();
        if (entry.fraction >= 0.97 || entry.fraction <= 0.03) entry.direction = entry.fraction >= 0.97 ? -1 : 1;
        lane.getPointAt(entry.fraction, position);
        position.y = 2;
        ship.group.visible = !patrolling && distance < 2000;
        if (!ship.group.visible) continue;
        lane.getTangentAt(entry.fraction, tangent).multiplyScalar(entry.direction);
        ship.update(dt, time, weather, position, Math.atan2(tangent.x, tangent.z), speed);
        if (distance < closest) {
          closest = distance;
          nearest = entry;
        }
      }
    },
  };
}
