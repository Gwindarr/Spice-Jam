import * as THREE from "three";
import { clearPath } from "../world/collision.js";

const kit = ThopterKit;
const aim = new THREE.Vector3(), point = new THREE.Vector3(), vector = new THREE.Vector3();

// The crosshair and muzzle must converge on the actual surface. The generic
// flight clearance box can sit several metres in front of a small exhaust.
export function airframeUnderSight(camera, direction, range, list) {
  let nearest = null;
  for (const target of list) {
    if (!target.hull?.frame?.parts) continue;
    const entry = ThopterHitboxes.contact(camera.position, direction, range, target);
    if (entry) {
      range = entry.distance;
      nearest = { ...entry, target };
    }
  }
  return nearest;
}

export function createAircraftSight(camera) {
  const panel = document.createElement("div");
  panel.id = "aircraftSight";
  panel.hidden = true;
  panel.innerHTML = '<strong></strong><span></span><div><i></i></div><b></b>';
  const [name, stats, track, zone] = panel.children;
  const pins = [0, 1].map(() => {
    const el = document.createElement("i");
    el.className = "enginePin";
    el.hidden = true;
    return el;
  });
  const result = document.createElement("div");
  result.id = "aircraftImpact";
  result.hidden = true;
  document.body.append(panel, ...pins, result);
  let time = 0, lastReadout;
  function report(contact) {
    if (!contact?.shielded && !contact?.zone) return;
    result.dataset.kind = contact.shielded ? "shield" : contact.destroyed ? "kill" : "hit";
    result.textContent = contact.shielded ? "Shield held · 0 damage"
      : contact.zone + (contact.destroyed ? " · Destroyed" : " hit · −" + Math.round(contact.loss) + " HP");
    time = contact.destroyed ? 1.6 : .95;
    result.hidden = false;
  }

  function markEngines(target) {
    const c = target.hull, scale = c.frame.size * GameTuning.thopterScale;
    const sin = Math.sin(target.yaw), cos = Math.cos(target.yaw);
    let firstX, firstY;
    for (let i = 0; i < 2; i++) {
      const [x, y, z] = c.frame.engines[i];
      point.set(target.x + scale * (x*cos + z*sin), target.y + scale*y, target.z + scale * (z*cos - x*sin));
      vector.subVectors(point, camera.position);
      const distance = vector.length();
      if (distance < 1) continue;
      const part = ThopterHitboxes.contact(camera.position, vector.normalize(), distance, target);
      if (!part?.weak || !clearPath(camera.position, point)) continue;
      point.project(camera);
      if (Math.abs(point.z) > 1 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1) continue;
      // At distance or from the side, two markers can cover the same pixel.
      if (firstX != null && Math.hypot((point.x - firstX) * innerWidth, (point.y - firstY) * innerHeight) < 24) continue;
      firstX = point.x;
      firstY = point.y;
      const pin = pins[i];
      pin.style.left = (50 + 50 * point.x) + "%";
      pin.style.top = (50 - 50 * point.y) + "%";
      pin.hidden = false;
    }
  }

  function update(spec, list, lock, dt) {
    time = Math.max(0, time - dt);
    result.hidden = !spec || time === 0;
    panel.hidden = true;
    for (const pin of pins) pin.hidden = true;
    if (!spec) return;
    const hit = airframeUnderSight(camera, camera.getWorldDirection(aim), spec.life * spec.velocity, list);
    const target = hit?.target ?? lock;
    const c = target?.hull;
    if (!c?.frame?.parts || (hit && !clearPath(camera.position, point.copy(camera.position).addScaledVector(aim, hit.distance)))) return;
    panel.hidden = false;
    const hp = Math.ceil(c.health), up = c.shield.active;
    const weak = hit?.weak && spec.rocket;
    const mass = c.patrol ? c.frame.kg : kit.performance(c).kg;
    const weapon = c.patrol ? "Guns" : c.weapon === "cargo" ? c.cargo + " spice" : kit.weapons[c.weapon].name;
    if (spec.rocket && !up) markEngines(target);
    const readout = [c.id, hp, Math.round(mass), weapon, up && Math.ceil(c.shield.charge * 100), spec.hull, hit?.name].join("/");
    if (readout === lastReadout) return;
    lastReadout = readout;
    name.textContent = c.frame.label + "  ·  " + hp + "/" + c.frame.hp + " hull";
    stats.textContent = weapon + "  ·  " + Math.round(mass) + " kg  ·  Shield " + (up ? Math.ceil(c.shield.charge * 100) + "%" : "off");
    track.firstChild.style.transform = "scaleX(" + c.health / c.frame.hp + ")";
    panel.dataset.kind = up ? "shield" : weak ? "critical" : "normal";
    const part = hit?.name ?? (spec.turn ? "Hammer" : "Lance");
    zone.textContent = up ? "Shield up · Blocks projectiles" : weak ? part + " · Lethal hit"
      : part + " · " + spec.hull + " damage" + (spec.rocket ? " · Aim for " + c.frame.weakPoint : "");
  }
  return { update, report, reset() { time = 0; update(null, [], null, 0); } };
}
