// Flight equipment, the pilot's targeting display and secondary fire.
// Online the server owns the projectile, impact and damage. Only the trail is extrapolated.
import * as THREE from "three";
import { camera, craftFX, flight, player, scene, sfx, shieldedDummies } from "./main.js";
import { clearPath, raycastWorldCollision } from "./collision.js";
import { getAllTrainingDummies } from "./weapons/maula.js";
import { isHolstered } from "./player/movement.js";
import { sendMoveUpdate } from "./multiplayer.js";
import { emitNoiseImpulse } from "./worms/noise.js";
import { npcs } from "./npcs.js";
import { bodyCenter } from "./player/player-model.js";
import { exposedPlayer, raiderHit } from "./raider.js";
import { triggerHoltzmanDetonation } from "./shield.js";
import { mp, remotePlayers, state } from "./state.js";
import { hitTarget } from "./targets.js";
import { blastPlayer, onlineBlast, wearBotShield } from "./blast.js";
import { sampleGroundHeight } from "./terrain.js";
import { CONFIG } from "./config.js";
import { checkRifleSegment } from "./weapons/rifle-targets.js";
import { noteRemoteShot } from "./weapons/weapon-pose.js";

const kit = ThopterKit;
const forward = new THREE.Vector3(0, 0, 1);
const v = new THREE.Vector3(), dir = new THREE.Vector3();
const rock = (p, d, max) => raycastWorldCollision(v.copy(p), dir.copy(d), max)?.distance;

function targets(includeBots = !mp.connected) {
  const list = [];
  for (const c of flight.combatants) {
    if (c.down) continue;
    const g = c.model.group;
    list.push({ id: c.id, hull: c, x: g.position.x, y: g.position.y, z: g.position.z, yaw: g.rotation.y });
  }
  if (includeBots) {
    for (const dummy of [...getAllTrainingDummies(), ...shieldedDummies, ...npcs]) {
      if (!dummy || dummy.dead) continue;
      dummy.targetPivot.getWorldPosition(v);
      list.push({ id: dummy.group.uuid, dummy, x: v.x, y: v.y, z: v.z });
    }
  }
  return list;
}

function damage(p, hit, list) {
  // Solo: the player's own rocket catches them too if they stand in its blast.
  const spec = kit.projectiles[p.kind];
  if (!mp.connected && spec.radius && p.owner === "local" && !list.some(t => t.player) && clearPath(p, player.position)) {
    const share = Math.max(0, 1 - Math.hypot(p.x - player.position.x, p.y - (player.position.y + 2.6), p.z - player.position.z) / spec.radius);
    blastPlayer(Math.round(spec.foot * share), p.kind, p);
  }
  for (const t of list) {
    const deathOrigin = new THREE.Vector3().copy(kit.cameFrom(p, t === hit));
    const amount = kit.damage(p, hit, t);
    if (!amount || (t !== hit && kit.projectiles[p.kind].rocket && !clearPath(p, t))) continue;
    if (t.player) {
      raiderHit(p.kind, amount, deathOrigin);
    } else if (t.hull) {
      flight.strike(t.hull, p.kind, amount);
      if (kit.projectiles[p.kind].rocket && !t.hull.stationary && !t.hull.down) flight.applyImpulse(t.id, kit.missileImpulse(p, hit, t, amount));
    } else if (t.dummy.shieldActive) {
      if (p.kind === "lasgun") { t.dummy.shieldHitFlash = 1; triggerHoltzmanDetonation(t.dummy.group.position); continue; }
      // Rounds wear the shield down until it drops; a rocket breaks it and part of the blast gets through.
      const through = wearBotShield(t.dummy, p.kind, amount);
      if (through) hitTarget(t.dummy, 1, through, { deathKind: p.kind, deathOrigin });
    } else hitTarget(t.dummy, 1, amount, { deathKind: p.kind, deathOrigin });
  }
}

export function createOrdnance() {
  const active = new Map(), beams = [], beamSounds = new Map();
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
  const slug = new THREE.Group();
  part(slug, tube(.18, 9), flame, 0, 0, -4.5);
  part(slug, tube(.42, 10), new THREE.MeshBasicMaterial({ color: 0xff822d,
    blending: THREE.AdditiveBlending, transparent: true, opacity: .36, depthWrite: false }), 0, 0, -5);
  rocket.name = "Guided missile";
  mine.name = "Proximity mine";
  beam.name = "Thopter lasgun";
  part(rocket, tube(0.36, 2.7), steel);
  part(rocket, new THREE.ConeGeometry(0.36, 1, 12).rotateX(Math.PI / 2), trim, 0, 0, 1.85).name = "Nose";
  part(rocket, new THREE.ConeGeometry(0.43, 6, 10).rotateX(-Math.PI / 2), flame, 0, 0, -4.35).name = "Exhaust";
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
    part(rack, tube(.135, 1.18), steel, side * 1.01, -.59, 2.2).name = "Barrel";
    part(rack, tube(.17, .2), trim, side * 1.01, -.59, 2.71).name = "Barrel";
    part(rack, tube(0.16, 0.1), flame, side * 1.01, -0.59, 1.68).name = "Emitter";
  }
  const racks = flight.crafts.filter(c => c.armed).map(c => {
    const mount = rack.clone();
    const cabin = new THREE.Group(), lamps = [];
    const count = kit.bays(c.modelType);
    for (let i = 0; i < count; i++) {
      const section = new THREE.Group();
      section.position.set(0, -0.58, (i - (count - 1) / 2) * 0.94);
      for (const side of [-1, 1]) {
        part(section, new THREE.BoxGeometry(0.7, 0.74, 0.88), steel, side * 1.12);
        part(section, new THREE.BoxGeometry(0.74, 0.78, 0.1), trim, side * 1.12, 0, 0.31);
        lamps.push(part(section, new THREE.BoxGeometry(0.045, 0.28, 0.54), trim, side * 1.48, 0.06, -0.05));
      }
      cabin.add(section);
    }
    c.model.body.add(mount, cabin);
    return { craft: c, mount, cabin, lamps, barrels: mount.children.filter(m => m.name === "Barrel"), tips: mount.children.filter(m => m.name === "Emitter") };
  });

  const lock = document.createElement("div");
  lock.id = "thopterLock";
  lock.hidden = true;
  document.body.appendChild(lock);
  // Estimate the Lance's lead from rendered
  // positions so it also works for remote pilots and vertical maneuvers.
  let tracked = null;
  const last = new THREE.Vector3(), velocity = new THREE.Vector3(), step = new THREE.Vector3();
  function showSight(target, shoulder, dt, muzzlePos) {
    const lead = shoulder && !state.launcher.turn;
    lock.hidden = true;
    if (!target) {
      tracked = null;
      return;
    }
    v.copy(target);
    if (lead) {
      if (tracked !== target.id) {
        tracked = target.id;
        last.copy(v);
        velocity.setScalar(0);
      }
      if (dt <= 0) return;
      step.subVectors(v, last).divideScalar(dt).clampLength(0, 180);
      velocity.lerp(step, 1 - Math.exp(-12 * dt));
      last.copy(v);
      if (velocity.lengthSq() < 4) return;
      // Refine flight time using the predicted position. Turns after
      // launch still defeat the estimate, and the rocket cannot steer.
      for (let i = 0; i < 4; i++) {
        const time = v.distanceTo(player.position) / state.launcher.velocity;
        v.copy(target).addScaledVector(velocity, time);
      }
      if (v.distanceTo(player.position) > state.launcher.velocity * state.launcher.life) return;
    } else tracked = null;
    v.project(camera);
    if (Math.abs(v.x) > 1 || Math.abs(v.y) > 1 || Math.abs(v.z) > 1) return;
    lock.hidden = false;
    lock.classList.toggle("lead", lead);
    lock.style.left = ((v.x + 1) * 50) + "%";
    lock.style.top = ((1 - v.y) * 50) + "%";
    lock.textContent = lead ? "LEAD" : "LOCK  " + Math.round((shoulder ? player.position : muzzlePos).distanceTo(target)) + " m";
  }

  const menu = document.createElement("div");
  menu.id = "thopterRack";
  menu.hidden = true;
  const title = document.createElement("strong");
  menu.appendChild(title);
  let allWeapons = false;
  const slots = [...kit.choices];
  slots.splice(6, 0, "thumper"); // Keep the Raptor rack on 7.
  const options = slots.map((weapon, index) => {
    const button = document.createElement("button");
    button.dataset.kit = weapon;
    button.append(document.createElement("span"), document.createElement("small"));
    button.addEventListener("pointerdown", event => {
      event.preventDefault();
      event.stopPropagation();
      fit(index);
    });
    menu.appendChild(button);
    return button;
  });
  document.body.appendChild(menu);

  // Compare complete loads at the same fuel level, even when the actual hold is empty.
  let menuKey;
  function updateMenu(craft) {
    const next = [craft.modelType, craft.weapon, craft.thumper, flight.workshop].join("/");
    if (menuKey === next) return;
    menuKey = next;
    const { frame, modelType } = craft;
    menu.classList.toggle("solo", !frame.bays);
    title.textContent = (flight.workshop ? "Arrakeen · Free" : "Admin") + " · " +
      (modelType === "raptor" ? "Raptor" : frame.label) + " · Full load";
    options.forEach((button, i) => {
      const weapon = button.dataset.kit;
      const [name, stats] = button.children;
      if (weapon === "thumper") {
        button.hidden = !craft.thumperRack;
        name.textContent = "7  " + (craft.thumper ? "Remove" : "Add") + " thumper";
        stats.textContent = "1 bay · " + kit.thumperKg + " kg";
        button.setAttribute("aria-pressed", String(craft.thumper));
        return;
      }
      button.hidden = kit.needsBay(weapon) && !frame.bays;
      if (button.hidden) return;
      const spec = kit.weapons[weapon];
      const payload = kit.capacity(modelType, weapon);
      const cargo = weapon === "cargo" ? kit.hold(craft.modelType, craft.thumper) : 0;
      const riders = weapon === "transport" ? kit.bays(craft.modelType, craft.thumper) : 0;
      const preview = kit.performance({ ...craft, mode: "glide", weapon, cargo, bags: 0, passengers: Array(riders),
        payload, ammo: frame.rounds, fuel: 100 });
      const fuel = Math.round((preview.burn - 1) * 100);
      name.textContent = (i + 1) + "  " + spec.name + (cargo ? " · " + cargo + " spice" :
        riders ? " · " + (riders + 1) + " seats" : payload ? " ×" + payload : "");
      stats.textContent = Math.round(preview.boost) + " m/s · " + (fuel ? "Fuel +" + fuel + "%" : "Best range");
      button.setAttribute("aria-pressed", String(craft.weapon === weapon));
    });
  }

  function fit(index) {
    const craft = flight.gunner, weapon = slots[index];
    const rack = weapon === "thumper";
    if (!craft || state.paused || (!weapon && !rack)) return;
    if (!flight.workshop && !(allWeapons && !mp.connected)) {
      flight.say("Change loadout at the Arrakeen landing field");
      return;
    }
    if (rack && !craft.thumperRack) return flight.say("Only the Raptor has a thumper rack");
    if (rack && !craft.thumper && !kit.canFitThumper(craft)) return flight.say("Free one bay before loading a thumper");
    if (!rack && kit.refitBlocked(craft, weapon)) return flight.say(kit.refitBlocked(craft, weapon));
    if (mp.connected) {
      sendMoveUpdate();
      mp.emit("thopterFit", rack ? { thumper: !craft.thumper } : { weapon });
    } else if (rack) craft.thumper = !craft.thumper;
    else if (flight.workshop) kit.service(craft, weapon);
    else if (craft.weapon !== weapon) Object.assign(craft, { weapon, payload: kit.capacity(craft.modelType, weapon) });
    sfx.maulaReload.play();
  }

  function fire(craft, direction) {
    if (!craft || state.paused) return;
    if (craft.mode === "landed") { flight.say("Take off to fire"); return; }
    if (!kit.weapons[craft.weapon].capacity) { flight.say("Guns only · Fit a secondary at Arrakeen"); return; }
    if (craft.weapon === "lasgun" && performance.now() < state.lasgunLockUntil) return;
    if (craft.weapon === "lasgun" && craft.shield.active) return flight.say("Lower shield to fire lasgun");
    if (!craft.fuel || craft.cooldown > 0) return;
    if (!craft.payload) { flight.say("Empty · Land on a home pad to reload"); return; }
    craft.cooldown = kit.weapons[craft.weapon].interval;
    craft.payload--;
    emitNoiseImpulse(0.24);
    if (mp.connected) {
      sendMoveUpdate();
      mp.emit("thopterFire", { direction: { x: direction.x, y: direction.y, z: direction.z } });
    } else {
      launch(kit.launch(craft, direction, targets(), ++serial, clearPath));
    }
    return true;
  }

  function reportShot(kind, point, local) {
    const volumeMultiplier = local ? 1 : Math.min(1, 150 / (40 + camera.position.distanceTo(point)));
    if (kind === "rifle") {
      sfx.rifleFire.play({ volumeMultiplier });
      craftFX.muzzle(point, false, .16);
    } else {
      const heavy = kind === "hammer";
      (heavy ? sfx.hammerFire : sfx.lanceFire).play({ volumeMultiplier });
      craftFX.muzzle(point, local, heavy ? .46 : .32);
      if (local) craftFX.shock(heavy ? .39 : .21);
    }
  }

  function fireOnFoot(origin, direction, kind) {
    if (mp.connected) {
      // Give the shooter the same immediate report and flash as solo.
      // The server still supplies the projectile and resolves every hit.
      reportShot(kind, origin, true);
      sendMoveUpdate();
      mp.emit(kind === "rifle" ? "rifleFire" : "rocketFire", { direction: { x: direction.x, y: direction.y, z: direction.z } });
    } else launch(kit.footShot("local", origin, direction, ++serial, kind, kit.projectiles[kind].turn ? targets() : [], clearPath));
  }

  function fireRaider(npc, origin, direction, kind) {
    const shot = kit.footShot(npc.root.uuid, origin, direction, ++serial, kind);
    shot.raider = true;
    launch(shot);
    return shot.id;
  }

  function launch(p, silent = false) {
    const spec = kit.projectiles[p.kind];
    const model = p.kind === "mine" ? mine : spec.rocket ? rocket : spec.gravity ? slug : null;
    const handheld = p.kind === "rifle" || (spec.rocket && p.kind !== "missile");
    const mesh = model?.clone();
    const start = new THREE.Vector3().copy(p);
    if (mesh) {
      if (handheld) {
        mesh.name = spec.name ?? "Rifle round";
        // Big enough to follow by eye from the shoulder to the target.
        mesh.scale.setScalar(p.kind === "hammer" ? 2.2 : p.kind === "lance" ? 1.6 : .55);
        if (p.kind === "lance") mesh.getObjectByName("Exhaust").material = cyan;
        if (p.kind === "hammer") mesh.getObjectByName("Nose").material = red;
      }
      mesh.position.copy(start);
      // Until the first simulation tick the default mesh faces world +Z
      // and its exhaust extends through the shooter.
      if (handheld) mesh.visible = false;
      scene.add(mesh);
    }
    const rifleStart = mp.connected && !silent && p.kind === "rifle" && mp.socket && p.owner === mp.socket.id
      ? start.clone() : null;
    active.set(p.id, { p, start, mesh, rifleStart, trail: 0, beacon: mesh?.getObjectByName("Beacon") });
    if (silent) return;
    const volumeMultiplier = Math.min(1, 150 / (40 + camera.position.distanceTo(start)));
    if (p.kind === "lasgun") {
      const last = beamSounds.get(p.source);
      beamSounds.set(p.source, state.elapsed);
      if (state.elapsed - last < .3) return;
    }
    if (handheld) {
      if (mp.connected && p.owner === mp.socket?.id) return; // already heard on this client
      const remote = remotePlayers.get(p.owner);
      if (remote) noteRemoteShot(remote, spec.rocket ? "launcher" : "rifle", p.d, start);
      reportShot(p.kind, start, p.owner === "local");
      return;
    }
    if (model === slug) {
      sfx.raptorGun.play({ volumeMultiplier, playbackRate: .68 });
      craftFX.muzzle(start, flight.pilot?.id === p.source);
      return;
    }
    const sound = p.kind === "mine" ? sfx.maulaReload : p.kind === "lasgun" ? sfx.lasgunFire : sfx.rocket;
    sound.play({ volumeMultiplier });
    if (p.kind !== "mine") craftFX.muzzle(start, flight.pilot?.id === p.source);
  }

  function checkPracticeHit(item, end) {
    const result = checkRifleSegment(item, end, targets(true), rock);
    if (!result) return false;
    const { round, hit } = result;
    finishImpact(item, { ...round, hit: hit.id });
    damage(round, hit, [hit]);
    return true;
  }

  function impact(data) {
    const item = active.get(data.id);
    if (!item) return;
    // A close impact can arrive in the same socket batch as its launch,
    // before animation has had a chance to advance the round.
    if (item.rifleStart && Number.isFinite(data.x) && checkPracticeHit(item, data)) return;
    finishImpact(item, data);
  }

  function finishImpact(item, data) {
    const { start, p, mesh } = item;
    active.delete(data.id);
    mesh?.removeFromParent();
    if (data.expired) return;
    const point = new THREE.Vector3().copy(data);
    const hull = data.hit && flight.combatants.some(c => c.id === data.hit);
    onlineBlast(point, p.kind);
    if (data.hit && (flight.pilot?.id === p.source || p.owner === (mp.socket?.id ?? "local"))) state.hitMarkerTimer = 0.15;
    if (p.kind === "lasgun") {
      const pulse = beam.clone();
      pulse.position.lerpVectors(start, point, 0.5);
      pulse.quaternion.setFromUnitVectors(forward, dir.subVectors(point, start).normalize());
      pulse.scale.z = start.distanceTo(point);
      scene.add(pulse);
      beams.push({ pulse, age: 0 });
      if (data.hit || data.blocked) craftFX.impact(point, dir.negate(), Boolean(data.hit));
    } else if (p.kind === "rifle" && data.hit && !hull) {
      craftFX.rifleHit(point);
      sfx.hitSoft.play({ volumeMultiplier: Math.min(1, 85 / (40 + camera.position.distanceTo(point))) });
    } else if (kit.projectiles[p.kind].gravity) {
      craftFX.impact(point, dir.copy(p.d).normalize().negate(), Boolean(data.hit));
      if (data.hit) sfx.armorHit.play({ volumeMultiplier: Math.min(.85, 130 / (40 + camera.position.distanceTo(point))) });
    } else {
      const range = camera.position.distanceTo(point);
      if (hull) {
        craftFX.rocketHit(point);
        sfx.craftBlast.play({ volumeMultiplier: Math.min(.8, 170 / (40 + range)), playbackRate: 1.25 });
        sfx.armorHit.play({ volumeMultiplier: Math.min(1, 160 / (40 + range)), playbackRate: .7 });
      } else {
        craftFX.burst(point);
        const sound = p.kind === "lance" || p.kind === "hammer" ? sfx.rocketImpact : sfx.rocketBurst;
        sound.play({ volumeMultiplier: Math.min(1, 190 / (35 + range)) });
      }
    }
  }

  function update(dt, craft, muzzle, direction) {
    for (const { craft: c, mount, tips, barrels, cabin, lamps } of racks) {
      c.cooldown = Math.max(0, (c.cooldown || 0) - dt);
      mount.visible = Boolean(kit.weapons[c.weapon].capacity);
      cabin.visible = c.weapon === "cargo" || c.weapon === "transport";
      if (cabin.visible) {
        const seats = c.weapon === "transport";
        const filled = seats ? c.passengers.length : Math.ceil(c.cargo / CONFIG.spiceMaxCarry);
        cabin.children.forEach((section, i) => {
          section.visible = i < kit.bays(c.modelType, c.thumper);
          lamps[i * 2].material = lamps[i * 2 + 1].material = i < filled ? (seats ? cyan : flame) : (seats ? steel : trim);
        });
      }
      for (const barrel of barrels) barrel.visible = c.weapon === "cannon";
      for (const tip of tips) {
        tip.position.z = c.weapon === "cannon" ? 2.81 : 1.68;
        tip.material = !c.payload ? steel : c.weapon === "mine" ? red : c.weapon === "lasgun" ? cyan : flame;
      }
    }
    menu.hidden = !craft || (!flight.workshop && !(allWeapons && !mp.connected)) || state.paused;
    if (!menu.hidden) updateMenu(craft);
    const seek = craft?.weapon === "missile" && craft.payload && craft.mode !== "landed" && !state.paused;
    const shoulder = !flight.piloting && !state.paused && !state.pvpDead && state.playerHealth > 0 &&
      state.equippedWeapon === "launcher" && state.rockets && !isHolstered();
    const list = seek || shoulder || active.size ? targets() : [];
    const target = seek ? kit.lock(muzzle, direction, list, craft.id, undefined, clearPath)
      : shoulder && kit.lock(camera.position, camera.getWorldDirection(dir), list, null, state.launcher.turn ? .987 : .94, clearPath);
    showSight(target, shoulder, dt, muzzle);
    for (const item of active.values()) {
      const { p, mesh, beacon } = item;
      if (mp.connected) {
        // The hit and its exact position arrive separately from the server.
        if (p.kind !== "lasgun") kit.advance(p, dt, list);
        if (item.rifleStart && checkPracticeHit(item, p)) continue;
        item.waited = (item.waited ?? 0) + dt;
        if (item.waited > kit.projectiles[p.kind].life + 2) { impact({ id: p.id, expired: true }); continue; }
      } else {
        // Only hostile solo rounds can hit the local pedestrian. Keep the
        // same terrain, hull collision and flight time as player projectiles.
        const victims = p.raider && exposedPlayer()
          ? [...list, {id: "local", player, ...bodyCenter(player, v)}] : list;
        const result = kit.advance(p, dt, victims, sampleGroundHeight, rock);
        if (result) {
          impact({ ...p, hit: result.hit?.id, blocked: result.blocked, expired: result.expired });
          if (!result.expired) damage(p, result.hit, victims);
          continue;
        }
      }
      if (!mesh) continue;
      mesh.position.copy(p);
      mesh.visible = true;
      // Grow a tracer or exhaust only as far back as the muzzle.
      if (p.kind === "rifle" || p.kind === "lance" || p.kind === "hammer") {
        const tail = p.kind === "rifle" ? 10 : 7.35;
        mesh.scale.z = Math.min(mesh.scale.x, kit.projectiles[p.kind].velocity * p.age / tail);
      }
      if (beacon) {
        mesh.rotation.y = p.age * 1.8;
        beacon.material = p.age < kit.weapons.mine.armTime ? trim : red;
        beacon.scale.setScalar(1.12 + Math.sin(p.age * 9) * 0.16);
      } else {
        mesh.quaternion.setFromUnitVectors(forward, dir.copy(p.d));
        if (!kit.projectiles[p.kind].rocket) continue;
        // Space exhaust puffs by distance so fast rounds leave a continuous trail.
        item.trail -= kit.projectiles[p.kind].velocity * dt;
        while (item.trail <= 0) {
          v.copy(mesh.position).addScaledVector(p.d, item.trail);
          if (p.kind === "lance" || p.kind === "hammer") craftFX.rocketTrail(v);
          else craftFX.exhaust(v);
          item.trail += 3;
        }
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
    lock.hidden = true;
    tracked = null;
    for (const { mesh } of active.values()) mesh?.removeFromParent();
    active.clear();
    beamSounds.clear();
    for (const { pulse } of beams) pulse.removeFromParent();
    beams.length = 0;
    for (const p of snapshot) launch(p, true);
  }
  return { fire, fireOnFoot, fireRaider, fit, update, launch, impact, reset,
    get allWeapons() { return allWeapons && !mp.connected; },
    toggleWeapons() { if (!mp.connected) allWeapons = !allWeapons; },
  };
}
