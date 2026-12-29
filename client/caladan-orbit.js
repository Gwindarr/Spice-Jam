import * as THREE from "three";
import { createHeighliner } from "../assets/heighliner.js";
import { inGuildBay } from "./space.js";

// The Caladan anchorage sits on the launch meridian. Translate the whole
// Arrakis ship, including its magnetic deck and Navigator, as a single unit.
export function createCaladanOrbit(scene, pad) {
  const ship = GameWorld.HEIGHLINER;
  const centre = new THREE.Vector3(pad.x, ship.y, pad.z - 310 - ship.length / 2);
  const bay = centre.clone();
  bay.y -= 6;
  bay.z += ship.length / 2;
  const berth = bay.clone();
  berth.z = centre.z + 75;
  let liner;
  function update(dt, camera) {
    const visible = camera.position.y > 680;
    if (!liner && visible) {
      liner = createHeighliner(THREE, ship);
      liner.group.position.copy(centre);
      scene.add(liner.group);
    }
    if (!liner) return;
    liner.group.visible = visible;
    if (!visible) return;
    const nearFactor = 1 - THREE.MathUtils.smoothstep(camera.position.distanceTo(centre), 320, 900);
    liner.update(dt, { cameraPos: camera.position, warpFactor: 0, nearFactor });
  }

  // Keep the hull and deck solid. Reserve the aft half of the hold for the
  // Navigator. The bow opens into a clear approach to the first landing ring.
  function blocked(x, y, z, margin = 0) {
    if (Math.abs(z - centre.z) > ship.length / 2 + margin) return false;
    const r = Math.hypot(x - centre.x, y - centre.y);
    if (r > ship.outerRadius + margin) return false;
    return r > ship.innerRadius - margin || y < ship.deckY + margin || z < centre.z - 74 + margin;
  }
  const aboard = (p) => inGuildBay(p, centre);
  const projected = new THREE.Vector3();
  function waypoint(camera, p, inbound) {
    const onApproach = p.z < bay.z + 40 && Math.abs(p.x - bay.x) < 40 && Math.abs(p.y - bay.y) < 35;
    const target = inbound ? pad : onApproach ? berth : bay;
    return marker(camera, p, target, inbound ? "Spaceport" : "Heighliner");
  }
  function marker(camera, p, target, name) {
    projected.copy(target).applyMatrix4(camera.matrixWorldInverse);
    const behind = projected.z >= 0;
    projected.z = -Math.max(0.1, Math.abs(projected.z));
    projected.applyMatrix4(camera.projectionMatrix);
    if (behind) projected.x = Math.sign(projected.x || 1) * Math.max(2, Math.abs(projected.x));
    const x = THREE.MathUtils.clamp(projected.x, -0.74, 0.74);
    const y = THREE.MathUtils.clamp(projected.y, -0.46, 0.52);
    return {
      x: (1 + x) * 50,
      y: (1 - y) * 50,
      label: name + " · " + Math.round(p.distanceTo(target)) + " m",
      edge: x !== projected.x || y !== projected.y,
      angle: Math.atan2(y - projected.y, projected.x - x),
    };
  }
  return { bay, berth, blocked, aboard, update, waypoint, marker };
}
