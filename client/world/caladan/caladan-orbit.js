import * as THREE from "three";
import { createHeighliner } from "../../../assets/heighliner.js";
import { inGuildBay } from "../../../shared/caladan/passage.js";

// Turn the port-side tunnel toward the spaceport. A pilot can climb
// straight up from the pad, level off and fly north into the hold.
export function createCaladanOrbit(scene, pad) {
  const ship = GameWorld.HEIGHLINER;
  const { CALADAN_SHIP, CALADAN } = GameWorld;
  const centre = new THREE.Vector3(CALADAN_SHIP.x - CALADAN.x, ship.y, CALADAN_SHIP.z - CALADAN.z);
  const bay = new THREE.Vector3(pad.x, ship.deckY + ship.bay.height / 2, centre.z + ship.halfWidth);
  const berth = bay.clone();
  berth.z = centre.z;
  let liner;
  function update(dt, camera) {
    const visible = camera.position.y > 680;
    if (!liner && visible) {
      liner = createHeighliner(THREE, ship);
      liner.group.position.copy(centre);
      liner.group.rotation.y = CALADAN_SHIP.yaw;
      scene.add(liner.group);
    }
    if (!liner) return;
    liner.group.visible = visible;
    if (!visible) return;
    const nearFactor = 1 - THREE.MathUtils.smoothstep(camera.position.distanceTo(centre), 320, 900);
    liner.update(dt, { cameraPos: camera.position, warpFactor: 0, nearFactor });
  }

  // The tunnel and the cargo hold meet at the same deck height.
  function blocked(x, y, z, margin = 0) {
    const along = x - centre.x, across = centre.z - z;
    if (Math.abs(along) > ship.length / 2 + margin || Math.abs(across) > ship.halfWidth + margin ||
        y < ship.bottom - margin || y > ship.top + margin) return false;
    if (y < ship.deckY + margin) return true;
    const hold = Math.abs(across) < ship.deckHalfWidth - margin && Math.abs(along) < ship.deckHalfLength - margin &&
      y < ship.deckY + ship.holdHeight - margin;
    const tunnel = across * ship.bay.side >= ship.deckHalfWidth - margin &&
      Math.abs(along - ship.bay.z) < ship.bay.halfWidth - margin && y < ship.deckY + ship.bay.height - margin;
    return !hold && !tunnel;
  }
  const aboard = (p) => inGuildBay(ship, centre.z - p.z, p.x - centre.x, p.y);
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
