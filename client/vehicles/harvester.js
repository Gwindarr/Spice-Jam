// The Sandcomb harvester on this screen. In a match the server runs it and this draws what
// the server says; in a solo game the same shared rules run here. Its hull follows the rule
// for every craft: what you see is what you stand on, and it carries you along.
import * as THREE from "three";
import { createSandcomb } from "../../assets/sandcomb.js";

const Rules = globalThis.GameHarvester;

export function createHarvester({ scene, craftFX, sfx, camera, groundHeight, surfaceType, nodes, clearNode, emitNoise, connected }) {
  let model = null;
  let sim = null;                 // solo: the machine itself. Online: unused.
  let server = null;              // online: the latest word from the server
  const shown = { x: 0, z: 0, heading: 0, speed: 0, phase: "lost", fill: 0, placed: false };
  // Shaped like a craft so the hull collision, carrying and camera code can treat it as one.
  const craft = { id: "sandcomb", frame: {}, shield: { active: false }, modelType: "sandcomb", mode: "landed", down: false, occupant: "crew", hullVy: 0, model: null };
  let cachedCrafts = null, cachedFrom = null, cachedCount = -1;
  let noiseIn = 0;
  const plain = [];

  // The spice fields as the shared rules want them.
  function fields() {
    const list = nodes();
    plain.length = list.length;
    for (let i = 0; i < list.length; i++) {
      const node = list[i], p = node.group.position;
      const item = plain[i] ??= {};
      item.id = node.id; item.type = node.type; item.tutorial = node.tutorial; item.active = node.active; item.x = p.x; item.z = p.z;
    }
    return plain;
  }

  function build() {
    model = createSandcomb(THREE);
    craft.model = model;
    scene.add(model.group);
  }

  function settle(dt) {
    const { position, rotation } = model.group;
    const { y, pitch, roll } = Rules.attitude(shown, groundHeight);
    const k = dt > 0 ? 1 - Math.exp(-3 * dt) : 1;
    position.x = shown.x;
    position.z = shown.z;
    position.y += (y - position.y) * k;
    rotation.order = "YXZ";
    rotation.y = shown.heading;
    rotation.x += (pitch - rotation.x) * k;
    rotation.z += (roll - rotation.z) * k;
  }

  // The server's word on where it is and what it is doing.
  function set(view) {
    server = view || null;
  }

  function update(dt) {
    let view;
    if (connected()) {
      sim = null;
      view = server;
    } else {
      server = null;
      if (!nodes().length) return;
      sim ??= Rules.start(fields(), surfaceType);
      if (dt > 0) {
        const { cleared, noise } = Rules.step(sim, dt, fields(), surfaceType);
        if (cleared !== null) clearNode(nodes().find(node => node.id === cleared));
        noiseIn -= dt;
        if (noise > 0 && noiseIn <= 0) {
          noiseIn = 1.5;
          emitNoise(sim, noise);
        }
      }
      view = sim;
    }
    if (!view || view.phase === "lost") {
      if (shown.placed && view?.health === 0) {
        const point = model.group.position.clone();
        point.y += 7;
        craftFX.explode(point);
        sfx.craftBlast.play({ volumeMultiplier: Math.min(1, 140 / (1 + camera.position.distanceTo(point))) });
      }
      if (model) model.group.visible = false;
      shown.placed = false;
      shown.phase = "lost";
      return;
    }
    if (!model) build();
    model.group.visible = true;
    if (!shown.placed || Math.hypot(view.x - shown.x, view.z - shown.z) > 30) {
      // First sight, or it has been replaced somewhere else: no sliding across the map.
      shown.x = view.x; shown.z = view.z; shown.heading = view.heading;
      shown.placed = true;
      settle(0);
    } else if (connected()) {
      // Roll on at its own speed between the server's updates, and ease out any difference.
      const k = 1 - Math.exp(-6 * dt);
      shown.x += Math.sin(view.heading) * view.speed * dt;
      shown.z += Math.cos(view.heading) * view.speed * dt;
      shown.x += (view.x - shown.x) * k;
      shown.z += (view.z - shown.z) * k;
      shown.heading += Math.atan2(Math.sin(view.heading - shown.heading), Math.cos(view.heading - shown.heading)) * k;
    } else {
      shown.x = view.x; shown.z = view.z; shown.heading = view.heading;
    }
    shown.speed = view.speed;
    shown.phase = view.phase;
    shown.fill = view.fill;
    shown.health = view.health;
    settle(dt);
    model.update(dt, { damage: 1 - view.health / Rules.HP, speed: view.speed, working: view.phase === "rake" ? 1 : 0, fill: view.fill });
  }

  // The craft list with the harvester added, for hull collision and the camera.
  function hullsWith(crafts) {
    if (!model || !model.group.visible) return crafts;
    if (crafts !== cachedFrom || crafts.length !== cachedCount) {
      cachedCrafts = crafts.concat(craft);
      cachedFrom = crafts;
      cachedCount = crafts.length;
    }
    return cachedCrafts;
  }

  // Solo testing: put it down ahead of a point.
  function bring(x, z, heading) {
    if (connected()) return false;
    sim ??= Rules.start(fields(), surfaceType);
    Object.assign(sim, Rules.create(x, z, heading), { home: sim.home });
    shown.placed = false;
    return true;
  }

  function describe() {
    if (shown.phase === "lost") return connected() ? "Sandcomb: lost, another is on its way" : "Sandcomb: not out";
    const doing = { idle: "looking for a field", travel: "rolling to a field", rake: "raking", full: "hoppers full, waiting to be emptied" }[shown.phase];
    return `Sandcomb: ${doing} · hoppers ${Math.round(shown.fill * 100)}% · at ${Math.round(shown.x)}, ${Math.round(shown.z)}`;
  }

  function target() {
    if (!shown.placed) return null;
    const g = model.group;
    return Rules.target(shown, { y: g.position.y, pitch: g.rotation.x, roll: g.rotation.z });
  }
  craft.damage = amount => Rules.damage(sim, amount);
  shown.damage = craft.damage;
  return { target, set, update, hullsWith, bring, describe, shown, craft, get model() { return model; } };
}
