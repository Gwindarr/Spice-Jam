// Flight equipment, the pilot's targeting display and secondary fire.
// Online the server owns the projectile, impact and damage. Only the trail is extrapolated.
import * as THREE from "three";
import { camera, craftFX, flight, scene, sfx, shieldedDummies, trainingDummy } from "./main.js";
import { raycastWorldCollision } from "./collision.js";
import { sendMoveUpdate } from "./multiplayer.js";
import { emitNoiseImpulse } from "./noise.js";
import { npcs } from "./npcs.js";
import { triggerHoltzmanDetonation } from "./shield.js";
import { mp, state } from "./state.js";
import { hitTarget } from "./targets.js";
import { sampleGroundHeight } from "./terrain.js";

const kit = ThopterKit;
const forward = new THREE.Vector3(0, 0, 1);
const v = new THREE.Vector3(), dir = new THREE.Vector3();
const rock = (p, d, max) => raycastWorldCollision(v.copy(p), dir.copy(d), max)?.distance;

function targets() {
  const list = [];
  for (const c of flight.crafts) {
    if (c.down) continue;
    const g = c.model.group;
    list.push({ id: c.id, hull: c, x: g.position.x, y: g.position.y, z: g.position.z, yaw: g.rotation.y });
  }
  if (!mp.connected) {
    for (const dummy of [trainingDummy, ...shieldedDummies, ...npcs]) {
      if (!dummy || dummy.dead) continue;
      dummy.targetPivot.getWorldPosition(v);
      list.push({ id: dummy.group.uuid, dummy, x: v.x, y: v.y, z: v.z });
    }
  }
  return list;
}

function damage(p, hit, list) {
  for (const t of list) {
    const amount = kit.damage(p, hit, t);
    if (!amount) continue;
    if (t.hull) flight.strike(t.hull, p.kind, amount);
    else if (shieldedDummies.includes(t.dummy) || t.dummy.shieldActive) {
      t.dummy.shieldHitFlash = 1;
      if (p.kind === "lasgun") triggerHoltzmanDetonation(t.dummy.group.position);
    } else hitTarget(t.dummy, 1, amount);
  }
}

export function createOrdnance() {
  const active = new Map(), beams = [];
  let serial = 0;
  const steel = new THREE.MeshStandardMaterial({ color: 0x48433e, metalness: 0.42, roughness: 0.56 });
  const trim = new THREE.MeshStandardMaterial({ color: 0xc09249, metalness: 0.5 });
  const hot = (r, g, b) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), toneMapped: false });
  const flame = hot(6, 2.5, 0.24), cyan = hot(0.28, 4, 6), red = hot(7, 0.09, 0.01);
  const tube = (r, len) => new THREE.CylinderGeometry(r, r, len, 12).rotateX(Math.PI / 2);
  function part(parent, geometry, material, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }
  const rocket = new THREE.Group(), mine = new THREE.Group(), beam = new THREE.Group();
  rocket.name = "Guided missile";
  mine.name = "Proximity mine";
  beam.name = "Thopter lasgun";
  part(rocket, tube(0.36, 2.7), steel);
  part(rocket, new THREE.ConeGeometry(0.36, 1, 12).rotateX(Math.PI / 2), trim, 0, 0, 1.85);
  part(rocket, new THREE.ConeGeometry(0.43, 6, 10).rotateX(-Math.PI / 2), flame, 0, 0, -4.35);
  for (let i = 0; i < 2; i++) part(rocket, new THREE.BoxGeometry(1.36, 0.07, 0.9), trim, 0, 0, -1).rotation.z = i * Math.PI / 2;
  part(mine, new THREE.IcosahedronGeometry(1.2, 1), steel);
  part(mine, new THREE.TorusGeometry(1.38, 0.12, 8, 24), trim).rotation.x = Math.PI / 2;
  part(mine, new THREE.TorusGeometry(1.42, 0.11, 8, 24), red).name = "Beacon";
  part(beam, tube(0.19, 1), cyan);
  const halo = new THREE.MeshBasicMaterial({ color: 0x07a4ff, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.28, depthWrite: false });
  part(beam, tube(0.8, 1), halo);

  // Two short pods either side of the fuselage. A change on the pad also shows on remote craft.
  const rack = new THREE.Group();
  for (const side of [-1, 1]) {
    part(rack, new THREE.BoxGeometry(0.58, 0.24, 0.57), steel, side * 0.77, -0.49, 0.86);
    part(rack, tube(0.23, 1.35), steel, side * 1.01, -0.59, 0.97);
    part(rack, tube(0.24, 0.12), trim, side * 1.01, -0.59, 1.52);
    part(rack, tube(0.16, 0.1), flame, side * 1.01, -0.59, 1.68).name = "Emitter";
  }
  const racks = flight.crafts.filter(c => c.armed).map(c => {
    const mount = rack.clone();
    c.model.body.add(mount);
    return { craft: c, mount, tips: mount.children.filter(m => m.name === "Emitter") };
  });

  const lock = document.createElement("div");
  lock.id = "thopterLock";
  lock.hidden = true;
  document.body.appendChild(lock);
  const menu = document.createElement("div");
  menu.id = "thopterRack";
  menu.hidden = true;
  const title = document.createElement("strong");
  menu.appendChild(title);
  let allWeapons = false;
  const options = kit.choices.map((weapon, index) => {
    const button = document.createElement("button");
    const spec = kit.weapons[weapon];
    button.textContent = (index + 1) + "  " + spec.name + (spec.capacity ? " ×" + spec.capacity : "");
    const stats = document.createElement("small");
    stats.textContent = spec.capacity ? "Speed −" + Math.round(100 - spec.speed * 100) +
      "% · Burn +" + Math.round(spec.burn * 100 - 100) + "%" : "Full speed · Best range";
    button.appendChild(stats);
    button.addEventListener("pointerdown", event => {
      event.preventDefault();
      event.stopPropagation();
      fit(index);
    });
    menu.appendChild(button);
    return button;
  });
  document.body.appendChild(menu);

  function fit(index) {
    const craft = flight.pilot, weapon = kit.choices[index];
    if (!craft?.armed || state.paused || !weapon) return;
    if (!flight.workshop && !(allWeapons && !mp.connected)) {
      flight.say("Fit weapons for free at the Arrakeen landing field");
      return;
    }
    if (mp.connected) {
      sendMoveUpdate();
      mp.emit("thopterFit", { weapon });
    } else if (flight.workshop) kit.service(craft, weapon);
    else if (craft.weapon !== weapon) Object.assign(craft, { weapon, payload: kit.weapons[weapon].capacity });
    sfx.maulaReload.play();
  }

  function fire(craft, direction) {
    if (!craft || state.paused) return;
    if (craft.mode === "landed") { flight.say("Take off to fire"); return; }
    if (craft.weapon === "scout") { flight.say("Guns only · Fit a secondary at Arrakeen"); return; }
    if (!craft.fuel || craft.cooldown > 0) return;
    if (!craft.payload) { flight.say("Empty · Land on a home pad to reload"); return; }
    craft.cooldown = kit.weapons[craft.weapon].interval;
    craft.payload--;
    emitNoiseImpulse(0.24);
    if (mp.connected) {
      sendMoveUpdate();
      mp.emit("thopterFire", { direction: { x: direction.x, y: direction.y, z: direction.z } });
    } else {
      launch(kit.launch(craft, direction, targets(), ++serial));
    }
  }

  function launch(p, silent = false) {
    const model = p.kind === "mine" ? mine : p.kind === "missile" ? rocket : null;
    const mesh = model?.clone();
    const start = new THREE.Vector3().copy(p);
    if (mesh) {
      mesh.position.copy(start);
      scene.add(mesh);
    }
    active.set(p.id, { p, start, mesh, trail: 0, beacon: mesh?.getObjectByName("Beacon") });
    if (silent) return;
    const volumeMultiplier = Math.min(1, 150 / (40 + camera.position.distanceTo(start)));
    const sound = p.kind === "mine" ? sfx.maulaReload : p.kind === "lasgun" ? sfx.lasgunFire : sfx.rocket;
    sound.play({ volumeMultiplier });
    if (p.kind !== "mine") craftFX.muzzle(start, flight.pilot?.id === p.source);
  }

  function impact(data) {
    const item = active.get(data.id);
    if (!item) return;
    const { start, p, mesh } = item;
    active.delete(data.id);
    mesh?.removeFromParent();
    if (data.expired) return;
    const point = new THREE.Vector3().copy(data);
    if (data.hit && flight.pilot?.id === p.source) state.hitMarkerTimer = 0.15;
    if (p.kind === "lasgun") {
      const pulse = beam.clone();
      pulse.position.lerpVectors(start, point, 0.5);
      pulse.quaternion.setFromUnitVectors(forward, dir.subVectors(point, start).normalize());
      pulse.scale.z = start.distanceTo(point);
      scene.add(pulse);
      beams.push({ pulse, age: 0 });
      if (data.hit || data.blocked) craftFX.impact(point, dir.negate(), Boolean(data.hit));
    } else {
      craftFX.burst(point);
      sfx.rocketBurst.play({ volumeMultiplier: Math.min(1, 190 / (35 + camera.position.distanceTo(point))) });
    }
  }

  function update(dt, craft, muzzle, direction) {
    for (const { craft: c, mount, tips } of racks) {
      c.cooldown = Math.max(0, (c.cooldown || 0) - dt);
      mount.visible = c.weapon !== "scout";
      for (const tip of tips) tip.material = !c.payload ? steel : c.weapon === "mine" ? red : c.weapon === "lasgun" ? cyan : flame;
    }
    menu.hidden = !craft || (!flight.workshop && !(allWeapons && !mp.connected)) || state.paused;
    if (!menu.hidden) title.textContent = flight.workshop ? "Arrakeen · Free outfitting" : "Admin · All weapons";
    if (!menu.hidden) options.forEach((el, i) => el.setAttribute("aria-pressed", String(craft.weapon === kit.choices[i])));
    const seek = craft?.weapon === "missile" && craft.payload && craft.mode !== "landed" && !state.paused;
    const list = seek || active.size ? targets() : [];
    const target = seek && kit.lock(muzzle, direction, list, craft.id);
    lock.hidden = !target;
    if (target) {
      v.copy(target).project(camera);
      lock.style.left = ((v.x + 1) * 50) + "%";
      lock.style.top = ((1 - v.y) * 50) + "%";
      lock.textContent = "LOCK  " + Math.round(muzzle.distanceTo(target)) + " m";
    }
    for (const item of active.values()) {
      const { p, mesh, beacon } = item;
      if (mp.connected) {
        // The hit and its exact position arrive separately from the server.
        p.age += dt;
        if (p.kind === "missile") {
          kit.guide(p, dt, list);
          v.copy(p).addScaledVector(p.d, kit.weapons.missile.velocity * dt);
          Object.assign(p, { x: v.x, y: v.y, z: v.z });
        }
        if (p.age > kit.weapons[p.kind].life + 2) { impact({ id: p.id, expired: true }); continue; }
      } else {
        const result = kit.advance(p, dt, list, sampleGroundHeight, rock);
        if (result) {
          impact({ ...p, hit: result.hit?.id, blocked: result.blocked, expired: result.expired });
          if (!result.expired) damage(p, result.hit, list);
          continue;
        }
      }
      if (!mesh) continue;
      mesh.position.copy(p);
      if (beacon) {
        mesh.rotation.y = p.age * 1.8;
        beacon.material = p.age < kit.weapons.mine.armTime ? trim : red;
        beacon.scale.setScalar(1.12 + Math.sin(p.age * 9) * 0.16);
      } else {
        mesh.quaternion.setFromUnitVectors(forward, dir.copy(p.d));
        item.trail -= dt;
        if (item.trail <= 0) { craftFX.exhaust(mesh.position); item.trail += 0.025; }
      }
    }
    for (let i = beams.length - 1; i >= 0; i--) {
      const b = beams[i];
      b.age += dt;
      const width = Math.max(0, 1 - b.age / 0.18);
      b.pulse.scale.x = b.pulse.scale.y = width;
      if (!width) { b.pulse.removeFromParent(); beams.splice(i, 1); }
    }
  }

  function reset(snapshot = []) {
    for (const { mesh } of active.values()) mesh?.removeFromParent();
    active.clear();
    for (const { pulse } of beams) pulse.removeFromParent();
    beams.length = 0;
    for (const p of snapshot) launch(p, true);
  }
  return { fire, fit, update, launch, impact, reset,
    get allWeapons() { return allWeapons && !mp.connected; },
    toggleWeapons() { if (!mp.connected) allWeapons = !allWeapons; },
  };
}
