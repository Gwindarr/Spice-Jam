// The Raptor Scout's weapons on the page: aiming and firing the nose guns, darts in flight and
// what they hit, the thumper under the hull, its bomb sight and its fall. Online the server
// checks every shot and hit and decides where a thumper lands (raptor-weapons.js in the root).
import * as THREE from "three";
import { getWorldCollisionHitNormal, raycastWorldCollision } from "./collision.js";
import { CONFIG } from "./config.js";
import { segmentHitsSphere } from "./knife.js";
import {
  camera, controls, dustFX, flight, player, scene, sfx, shieldedDummies, trainingDummy,
} from "./main.js";
import { triggerMaulaDustPuff } from "./maula.js";
import { sendMoveUpdate } from "./multiplayer.js";
import { emitNoiseHotspot, emitNoiseImpulse } from "./noise.js";
import { npcs } from "./npcs.js";
import { mp, remotePlayers, state } from "./state.js";
import { hitTarget, triggerRemoteShieldBlockFeedback } from "./targets.js";
import { getSurfaceType, isInsideWorldBounds, sampleGroundHeight } from "./terrain.js";
import { plantThumper } from "./thumper.js";

import { MAX_DARTS, createGunFactory, createTracers, aimGuns, coolGuns, heatGuns } from "./thopter-guns.js";
const FORWARD = new THREE.Vector3(0, 0, 1);
const { clamp } = THREE.MathUtils;

// Seconds to fall `drop` units when let go at vertical speed vy (up is positive).
const fallSeconds = (drop, vy) => (vy + Math.sqrt((vy * vy) + (2 * CONFIG.raptorThumperGravity * Math.max(0, drop)))) / CONFIG.raptorThumperGravity;

export function createRaptorWeapons() {
  const { buildCanister, mountGuns } = createGunFactory(CONFIG.shadowEnabled);
  // Guns and thumper on each craft. They hang from the hull, so they bank and pitch with it.
  const mounts = new Map();
  for (const craft of flight.crafts.filter((c) => c.armed)) {
    const { body } = craft.model;
    const mount = mountGuns(body);
    const canister = buildCanister();
    canister.position.set(0, -1.18, 0.1);
    body.add(canister);
    Object.assign(craft, { heat: 0, jammed: false, quiet: 1 });
    mounts.set(craft, { ...mount, canister });
  }

  // ── Darts, drawn together ──
  const darts = [];
  const drawTracers = createTracers(scene);

  // ── Bomb sight: a ring on the sand as wide as the drop may miss by ──
  const mark = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 56).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.75, depthWrite: false, depthTest: false, fog: false, toneMapped: false, side: THREE.DoubleSide }));
  const cross = new THREE.Mesh(new THREE.CircleGeometry(1.2, 4).rotateX(-Math.PI / 2), mark.material);
  mark.renderOrder = cross.renderOrder = 30;
  mark.visible = cross.visible = false;
  mark.frustumCulled = false;
  scene.add(mark, cross);

  // ── Gun sight: shows where the guns point when they cannot turn as far as the view ──
  const sight = document.createElement("div");
  sight.id = "raptorSight";
  document.body.appendChild(sight);

  const falling = new Map();    // thumpers in the air: drop id -> { ... }
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
  const muzzle = new THREE.Vector3(), gunDir = new THREE.Vector3(0, 0, 1), target = new THREE.Vector3();
  const bombMark = { x: 0, z: 0, sand: false };
  let held = false, wait = 0, shotId = 0, hadThumper = true, lastCraft = null, soloDrops = 0;

  const pilotCraft = () => (flight.pilot?.armed ? flight.pilot : null);
  const ready = () => controls.isLocked && !state.paused;
  const loudness = (position) => clamp(140 / (40 + camera.position.distanceTo(position)), 0.05, 1);

  // Finds what the middle of the view is on and turns the guns to it, as far as they go.
  function aim(craft) {
    camera.getWorldDirection(v1);
    const start = v2.copy(camera.position);
    const skip = camera.position.distanceTo(player.position); // nothing nearer than the craft itself
    let distance = CONFIG.raptorGunRange + skip;
    const rock = raycastWorldCollision(start, v1, distance);
    if (rock && rock.distance > skip) distance = rock.distance;
    for (let s = skip; s < distance; s += 5) {
      if (start.y + (v1.y * s) < sampleGroundHeight(start.x + (v1.x * s), start.z + (v1.z * s))) { distance = s; break; }
    }
    target.copy(start).addScaledVector(v1, distance);
    const hull = flight.hitTest(start, target, 1.5);
    if (hull && hull.distance > skip) target.copy(start).addScaledVector(v1, hull.distance);

    const mount = mounts.get(craft);
    mount.muzzle(0, muzzle).lerp(mount.muzzle(1, v3), 0.5);
    aimGuns(gunDir.subVectors(target, muzzle).normalize(), craft.yaw);
    turnGuns(craft, gunDir);
  }

  function turnGuns(craft, direction) {
    mounts.get(craft).turn(direction);
  }

  function launch(craft, direction, shot) {
    mounts.get(craft).fire(v3);
    if (darts.length >= MAX_DARTS) darts.shift();
    darts.push({ position: v3.clone(), direction: direction.clone(), travelled: 0, shot });
    sfx.raptorGun.play({ volumeMultiplier: craft === flight.pilot ? 1 : loudness(v3) });
  }

  function shoot(craft) {
    shotId += 1;
    heatGuns(craft);
    if (craft.jammed) {
      sfx.maulaReload.play({ volumeMultiplier: 0.9, playbackRate: 0.7 });
    }
    if (mp.connected) {
      sendMoveUpdate(); // the server fires from where it last had us
      mp.emit("raptorFire", { shot: shotId, direction: { x: gunDir.x, y: gunDir.y, z: gunDir.z } });
    }
    launch(craft, gunDir, shotId);
    emitNoiseImpulse(CONFIG.raptorGunOwnNoise * 0.3);
  }

  // ── What a dart hits. Returns true when it stops there. ──
  const at = new THREE.Vector3();
  function strikeTargets(dart, start, end) {
    const hull = flight.hitTest(start, end, 0.6);
    if (hull) {
      if (mp.connected) mp.emit("raptorHit", { shot: dart.shot, craftId: hull.craft.id });
      else flight.strike(hull.craft, "raptorGuns", CONFIG.raptorGunHullDamage);
      state.hitMarkerTimer = 0.18;
      at.copy(start).addScaledVector(dart.direction, hull.distance);
      triggerMaulaDustPuff(at, v3.copy(dart.direction).negate());
      sfx.maulaImpact.play({ volumeMultiplier: 0.9, playbackRate: 1.7 });
      return true;
    }
    for (const [, rp] of remotePlayers) {
      if (rp.dead || rp.data.vehicle) continue;
      at.copy(rp.mesh.position).y += 2.8;
      if (!segmentHitsSphere(start, end, at, 2)) continue;
      if (rp.data.shieldActive) triggerRemoteShieldBlockFeedback(rp, at);
      else {
        mp.emit("raptorHit", { shot: dart.shot, targetId: rp.data.id });
        state.hitMarkerTimer = 0.18;
        sfx.maulaImpact.play({ volumeMultiplier: 0.9, playbackRate: 1.3 });
      }
      return true;
    }
    for (const dummy of [trainingDummy, ...shieldedDummies, ...npcs]) {
      if (!dummy || dummy.dead) continue;
      dummy.targetPivot.getWorldPosition(at);
      if (!segmentHitsSphere(start, end, at, 1.8)) continue;
      if (shieldedDummies.includes(dummy)) dummy.shieldHitFlash = 1;
      else hitTarget(dummy, 0.6, CONFIG.raptorGunFootDamage);
      return true;
    }
    return false;
  }

  function sandSpurt(x, y, z) {
    for (let i = 0; i < 5; i += 1) {
      dustFX.emit(x, y + 0.3, z, (Math.random() - 0.5) * 8, 10 + (Math.random() * 13), (Math.random() - 0.5) * 8,
        { size: 1.5, grow: 6, life: 0.7 + (Math.random() * 0.4), alpha: 0.42, drag: 2.2, gravity: -9 });
    }
  }

  // Solo play: darts in the sand draw the worm, as the server does it online.
  function sandNoise(x, z) {
    const list = state.noiseHotspots;
    const i = list.findIndex((h) => h.kind === "gunfire");
    const near = i >= 0 && Math.hypot(list[i].position.x - x, list[i].position.z - z) < CONFIG.raptorGunNoiseSpread;
    const strength = Math.min(1, (near ? list[i].baseStrength : 0) + CONFIG.raptorGunNoise);
    if (i >= 0) list.splice(i, 1);
    emitNoiseHotspot("gunfire", { x, z }, strength, { signLevel: strength, radius: 1200 }); // the only listener is the pilot, well away from it
  }

  function updateDarts(delta) {
    for (let i = darts.length - 1; i >= 0; i -= 1) {
      const dart = darts[i];
      const step = Math.min(CONFIG.raptorGunSpeed * delta, CONFIG.raptorGunRange - dart.travelled);
      let reach = step, stop = step <= 0, surface = null, normal = null;
      const start = v1.copy(dart.position);
      const rock = raycastWorldCollision(start, dart.direction, step);
      if (rock) { reach = rock.distance; surface = "rock"; normal = getWorldCollisionHitNormal(rock, v3).clone(); }
      const end = v2.copy(start).addScaledVector(dart.direction, reach);
      const ground = sampleGroundHeight(end.x, end.z);
      if (end.y <= ground) {
        const above = start.y - sampleGroundHeight(start.x, start.z), below = ground - end.y;
        end.lerpVectors(start, end, clamp(above / Math.max(0.001, above + below), 0, 1));
        end.y = sampleGroundHeight(end.x, end.z);
        surface = getSurfaceType(end.x, end.z);
        normal = null;
      }
      if (dart.shot && strikeTargets(dart, start, end)) stop = true;
      else if (surface) {
        stop = true;
        if (surface === "sand") {
          sandSpurt(end.x, end.y, end.z);
          if (dart.shot && !mp.connected) sandNoise(end.x, end.z);
        } else {
          triggerMaulaDustPuff(end, normal || v3.set(0, 1, 0));
          if (Math.random() < 0.4) sfx.maulaImpact.play({ volumeMultiplier: loudness(end) * 0.7 });
        }
      }
      dart.position.copy(end);
      dart.travelled += step;
      if (stop || !isInsideWorldBounds(end.x, end.z, 4)) darts.splice(i, 1);
    }
    drawTracers(darts);
  }

  // ── The thumper ──
  // Where it would land if let go now, for the sight.
  function updateMark(craft) {
    const show = Boolean(craft && craft.thumper && craft.mode !== "landed" && !state.paused);
    mark.visible = cross.visible = show;
    if (!show) return;
    const p = player.position;
    let ground = sampleGroundHeight(p.x, p.z), x = p.x, z = p.z;
    for (let i = 0; i < 3; i += 1) {
      const v = player.userData.velocity, seconds = fallSeconds(p.y - ground, v.y);
      x = p.x + (v.x * seconds);
      z = p.z + (v.z * seconds);
      ground = sampleGroundHeight(x, z);
    }
    Object.assign(bombMark, { x, z, sand: isInsideWorldBounds(x, z, 14) && getSurfaceType(x, z) === "sand" });
    mark.position.set(x, ground + 0.5, z);
    cross.position.copy(mark.position);
    const height = Math.max(0, p.y - sampleGroundHeight(p.x, p.z));
    mark.scale.setScalar(Math.max(4, height * CONFIG.raptorThumperScatter));
    mark.material.color.setHex(bombMark.sand ? 0xffd27a : 0xff5a3c);
  }

  function dropThumper() {
    const craft = pilotCraft();
    if (!craft || !ready()) { if (flight.piloting && ready()) flight.say("This craft carries no thumper"); return false; }
    if (craft.mode === "landed") { flight.say("Take off to drop the thumper"); return false; }
    if (!craft.thumper) { flight.say("No thumper · land on your pad for another"); return false; }
    if (mp.connected) {
      sendMoveUpdate();
      mp.emit("raptorThumper", { x: bombMark.x, z: bombMark.z, vy: player.userData.velocity.y });
      return true;
    }
    craft.thumper = false;
    const from = player.position.clone();
    const off = Math.sqrt(Math.random()) * Math.max(0, from.y - sampleGroundHeight(from.x, from.z)) * CONFIG.raptorThumperScatter;
    const angle = Math.random() * Math.PI * 2;
    const x = bombMark.x + (Math.cos(angle) * off), z = bombMark.z + (Math.sin(angle) * off);
    const to = { x, y: sampleGroundHeight(x, z), z };
    const vy = player.userData.velocity.y, seconds = Math.max(0.2, fallSeconds(from.y - to.y, vy));
    const drop = `solo${soloDrops += 1}`;
    startFall({ drop, from, to, vy, seconds });
    falling.get(drop).landed = () => land({ drop, ...to, broken: getSurfaceType(x, z) !== "sand" || !isInsideWorldBounds(x, z, 12) }, true);
    return true;
  }

  function startFall({ drop, from, to, vy = 0, seconds }) {
    if (![from?.x, from?.y, from?.z, to?.x, to?.y, to?.z, seconds].every(Number.isFinite)) return;
    const model = buildCanister();
    model.scale.setScalar(2.5);
    scene.add(model);
    falling.set(drop, { model, from: { x: from.x, y: from.y, z: from.z }, to, vy: Number(vy) || 0, seconds, age: 0, landed: null });
    sfx.maulaKick.play({ volumeMultiplier: loudness(v1.set(from.x, from.y, from.z)) });
  }

  function updateFalling(delta) {
    for (const [drop, fall] of falling) {
      fall.age += delta;
      const t = Math.min(1, fall.age / fall.seconds);
      const { from, to, model } = fall, up = fall.vy * fall.seconds;
      model.position.set(from.x + ((to.x - from.x) * t), from.y + (up * t) + ((to.y - from.y - up) * t * t), from.z + ((to.z - from.z) * t));
      v1.set((to.x - from.x) / fall.seconds, (up + (2 * (to.y - from.y - up) * t)) / fall.seconds, (to.z - from.z) / fall.seconds);
      if (v1.lengthSq() > 0.01) model.quaternion.setFromUnitVectors(FORWARD, v1.normalize());
      if (t >= 1 && fall.landed) fall.landed();
      else if (fall.age > fall.seconds + 3) removeFall(drop); // the server never said it landed
    }
  }

  function removeFall(drop) {
    const fall = falling.get(drop);
    if (fall) scene.remove(fall.model);
    falling.delete(drop);
  }

  function land({ drop, x, y, z, broken }, mine) {
    removeFall(drop);
    if (![x, y, z].every(Number.isFinite)) return;
    v1.set(x, y, z);
    for (let i = 0; i < (broken ? 8 : 16); i += 1) {
      const a = Math.random() * Math.PI * 2, out = 5 + (Math.random() * 9);
      dustFX.emit(x, y + 0.5, z, Math.cos(a) * out, 4 + (Math.random() * 10), Math.sin(a) * out,
        { size: 2.5, grow: 9, life: 1.1 + (Math.random() * 0.6), alpha: 0.42, drag: 1.8, gravity: -6 });
    }
    sfx.hitSoft.play({ volumeMultiplier: loudness(v1), playbackRate: 0.6 });
    if (!mine) return;
    if (broken) flight.say("The thumper broke on rock");
    else {
      plantThumper(v1, { dropped: true });
      flight.say("Thumper down · stay high");
    }
  }

  // ── Every frame, after the craft have moved ──
  function update(delta) {
    const craft = pilotCraft();
    for (const [c, mount] of mounts) {
      if (c === craft) {
        coolGuns(c, delta);
      } else if (!c.occupant) Object.assign(c, { heat: 0, jammed: false });
      mount.canister.visible = c.thumper;
      mount.update(delta);
    }
    if (craft !== lastCraft) { held = false; lastCraft = craft; hadThumper = craft?.thumper; }

    wait = Math.max(0, wait - delta);
    const armed = Boolean(craft) && craft.mode !== "landed";
    if (craft) {
      craft.model.group.updateWorldMatrix(true, true);
      if (armed) aim(craft);
      else turnGuns(craft, gunDir.set(Math.sin(craft.yaw), 0, Math.cos(craft.yaw)));
      if (held && armed && ready() && !craft.jammed && wait <= 0) {
        wait += 1 / CONFIG.raptorGunRate;
        shoot(craft);
      }
      // Solo play: a craft that sets down on its pad takes on a new thumper.
      if (!mp.connected && !craft.thumper && !armed && Math.hypot(player.position.x - craft.pad.x, player.position.z - craft.pad.z) < CONFIG.raptorRearmRange) craft.thumper = true;
      if (craft.thumper && !hadThumper) flight.say("Thumper loaded");
      hadThumper = craft.thumper;
    }
    updateDarts(delta);
    updateFalling(delta);
    updateMark(craft);

    sight.classList.toggle("show", armed);
    if (armed) {
      v1.copy(muzzle).addScaledVector(gunDir, Math.max(30, muzzle.distanceTo(target))).project(camera);
      sight.style.left = `${((v1.x * 0.5) + 0.5) * 100}%`;
      sight.style.top = `${((-v1.y * 0.5) + 0.5) * 100}%`;
      sight.style.setProperty("--heat", `${Math.round(craft.heat * 360)}deg`);
      sight.classList.toggle("jammed", craft.jammed);
    }
  }

  return {
    update,
    dropThumper,
    pull() {
      const craft = pilotCraft();
      if (!craft || !ready()) { if (flight.piloting && ready()) flight.say("This craft is unarmed"); return false; }
      if (craft.mode === "landed") { flight.say("Take off to fire"); return false; }
      held = true;
      return true;
    },
    release() { held = false; },
    get status() {
      const craft = pilotCraft();
      return craft && { heat: craft.heat, jammed: craft.jammed, thumper: craft.thumper };
    },
    get dartCount() { return darts.length; },
    bombMark,
    // From the server
    remoteShot({ id, direction }) {
      const craft = flight.crafts.find((c) => c.armed && c.occupant === id);
      if (!craft || craft.down || ![direction?.x, direction?.y, direction?.z].every(Number.isFinite)) return;
      v1.set(direction.x, direction.y, direction.z).normalize();
      craft.model.group.updateWorldMatrix(true, true);
      turnGuns(craft, v1);
      mounts.get(craft).guns.forEach((gun) => gun.pivot.updateWorldMatrix(true, false));
      launch(craft, v1, 0);
    },
    dropped: startFall,
    landed(data) { land(data, data.id === mp.socket?.id); },
    refused(reason) {
      if (reason === "busy") flight.say("Your last thumper is still working");
      else if (reason === "empty") flight.say("No thumper · land on your pad for another");
    },
  };
}
