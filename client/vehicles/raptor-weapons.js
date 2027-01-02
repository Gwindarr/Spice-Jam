// All thopters have nose guns. The Raptor also carries a thumper under its hull.
// This handles aiming, darts in flight, impacts, the bomb sight and drops. Online the server
// checks every shot and hit and decides where a thumper lands (raptor-weapons.js in the root).
import * as THREE from "three";
import { getWorldCollisionHitNormal, raycastHull, raycastWorldCollision } from "../world/collision.js";
import { CONFIG } from "../config.js";
import { segmentHitsSphere } from "../weapons/targeting.js";
import {
  camera, controls, craftFX, dustFX, flight, player, scene, sfx, shieldedDummies, trainingDummy,
} from "../main.js";
import { triggerMaulaDustPuff } from "../weapons/maula.js";
import { sendMoveUpdate } from "../multiplayer/connection.js";
import { emitNoiseHotspot, emitNoiseImpulse } from "../worms/noise.js";
import { npcs } from "../missions/npcs.js";
import { mp, remotePlayers, state, ui } from "../state.js";
import { hitTarget, triggerRemoteShieldBlockFeedback } from "../weapons/targets.js";
import { getSurfaceType, isInsideWorldBounds, sampleGroundHeight } from "../world/arrakis/terrain.js";
import { createOrdnance } from "./thopter-ordnance.js";
import { plantThumper } from "../worms/thumper.js";

const MAX_DARTS = 80;
const TRACER = 23;            // length of a dart's streak
const MUZZLE_X = 0.24;        // the guns, in the craft model's own units
const PIVOT = new THREE.Vector3(0, -0.98, 2.95);
const BARREL = 1.05;
const FORWARD = new THREE.Vector3(0, 0, 1);
const { clamp } = THREE.MathUtils;
const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

// Seconds to fall `drop` units when let go at vertical speed vy (up is positive).
const fallSeconds = (drop, vy) => (vy + Math.sqrt((vy * vy) + (2 * CONFIG.raptorThumperGravity * Math.max(0, drop)))) / CONFIG.raptorThumperGravity;

export function createRaptorWeapons(harvester) {
  const steel = new THREE.MeshStandardMaterial({ color: 0x3b3d3c, roughness: 0.42, metalness: 0.6 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xb08a4a, roughness: 0.4, metalness: 0.6 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x5a422f, roughness: 0.85, metalness: 0.1 });
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.2, 0.48), transparent: true, opacity: 0.93, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const mesh = (geometry, material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = CONFIG.shadowEnabled;
    return m;
  };
  const along = (geometry) => geometry.rotateX(Math.PI / 2); // cylinders lie along +Z
  const parts = {
    jacket: along(new THREE.CylinderGeometry(0.095, 0.115, 0.5, 12)),
    barrel: along(new THREE.CylinderGeometry(0.045, 0.05, 0.8, 10)),
    ring: along(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 12)),
    flash: along(new THREE.ConeGeometry(0.46, 1.9, 8)).translate(0, 0, 0.95),
    drum: along(new THREE.CylinderGeometry(0.2, 0.2, 0.2, 14)),
    bracket: new THREE.BoxGeometry(0.72, 0.36, 0.48),
    can: along(new THREE.CylinderGeometry(0.17, 0.2, 1.7, 12)),
    band: along(new THREE.CylinderGeometry(0.215, 0.215, 0.08, 12)),
    spike: along(new THREE.ConeGeometry(0.13, 0.5, 10)),
  };

  // The thumper as it is carried and as it falls: lying along +Z, spike first.
  function buildCanister() {
    const group = new THREE.Group();
    group.add(mesh(parts.can, wood), mesh(parts.band, brass, 0, 0, 0.55), mesh(parts.band, brass, 0, 0, -0.45), mesh(parts.spike, steel, 0, 0, 1.08));
    return group;
  }

  // Mount the weapons on the hull so they bank and pitch with it.
  const mounts = new Map();
  flight.onCraftReady(craft => {
    if (!craft.armed) return;
    const { body } = craft.model;
    // The Dragonfly's chin sits higher above the gun pivots.
    if (craft.modelType === "dragonfly" || craft.modelType === "dragonfly-solo") body.add(mesh(parts.bracket, steel, 0, -0.78, PIVOT.z - 0.09));
    const guns = [-1, 1].map((side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * MUZZLE_X, PIVOT.y, PIVOT.z);
      const flash = new THREE.Mesh(parts.flash, glow);
      flash.position.z = BARREL;
      flash.visible = false;
      pivot.add(mesh(parts.jacket, steel, 0, 0, 0.18), mesh(parts.barrel, steel, 0, 0, 0.65), mesh(parts.ring, brass, 0, 0, 0.44), mesh(parts.ring, steel, 0, 0, 1.02), flash);
      body.add(pivot);
      return { pivot, flash, kick: 0 };
    });
    body.add(mesh(parts.drum, brass, 0, PIVOT.y - 0.05, PIVOT.z - 0.12));
    const canister = craft.thumperRack ? buildCanister() : null;
    if (canister) {
      canister.position.set(0, -1.18, 0.1);
      body.add(canister);
    }
    Object.assign(craft, { heat: 0, jammed: false, quiet: 1 });
    mounts.set(craft, { body, guns, canister, next: 0 });
  });

  // ── Darts, drawn together ──
  const darts = [];
  // Taper the ember behind a white-hot head. The wider sheath keeps the
  // round readable looking straight down its path, even without bloom.
  function tracers(radius, intensity) {
    const shape = along(new THREE.CylinderGeometry(radius, radius * 0.1, TRACER, 8));
    const colors = [];
    const vertices = shape.attributes.position;
    for (let i = 0; i < vertices.count; i++) {
      if (vertices.getZ(i) > 0) colors.push(6, 3.3, 0.85, intensity);
      else colors.push(2.2, 0.19, 0.005, 0);
    }
    shape.setAttribute("color", new THREE.Float32BufferAttribute(colors, 4));
    const mesh = new THREE.InstancedMesh(shape, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }), MAX_DARTS);
    mesh.frustumCulled = false;
    mesh.count = 0;
    scene.add(mesh);
    return mesh;
  }
  const streaks = tracers(0.28, 1), halos = tracers(0.67, 0.14);
  halos.instanceMatrix = streaks.instanceMatrix;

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
  const warning = document.createElement("span");
  warning.hidden = true;
  sight.appendChild(warning);
  document.body.appendChild(sight);

  const ordnance = createOrdnance(harvester);
  const falling = new Map();    // thumpers in the air: drop id -> { ... }
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
  const muzzle = new THREE.Vector3(), gunDir = new THREE.Vector3(0, 0, 1), target = new THREE.Vector3();
  const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
  const matrix = new THREE.Matrix4(), unit = new THREE.Vector3(1, 1, 1);
  const bombMark = { x: 0, z: 0, sand: false };
  let aimingDrop = null;
  let beamHeld = false;
  let held = false, wait = 0, shotId = 0, hadThumper = true, lastCraft = null, soloDrops = 0;

  const pilotCraft = () => flight.gunner;
  const ready = () => controls.isLocked && !state.paused;
  const loudness = (position) => clamp(140 / (40 + camera.position.distanceTo(position)), 0.05, 1);

  function muzzleOf(craft, side, out) {
    const { guns } = mounts.get(craft);
    return guns[side].pivot.localToWorld(out.set(0, 0, BARREL));
  }

  // Finds what the middle of the view is on and turns the guns to it, as far as they go.
  function aim(craft) {
    camera.getWorldDirection(v1);
    const start = v2.copy(camera.position);
    const skip = camera.position.distanceTo(player.position); // nothing nearer than the craft itself
    const spec = ThopterKit.weapons[craft.weapon];
    const range = spec.range ?? (spec.gravity ? spec.velocity * spec.life : CONFIG.raptorGunRange);
    let distance = range + skip;
    const rock = raycastWorldCollision(start, v1, distance);
    if (rock && rock.distance > skip) distance = rock.distance;
    for (let s = skip; s < distance; s += 5) {
      if (start.y + (v1.y * s) < sampleGroundHeight(start.x + (v1.x * s), start.z + (v1.z * s))) { distance = s; break; }
    }
    target.copy(start).addScaledVector(v1, distance);
    const hull = flight.hitTest(start, target, 1.5);
    let shielded = false;
    if (hull && hull.distance > skip) {
      distance = hull.distance;
      shielded = hull.craft.shield.active;
    }

    // Zero at the depth under the crosshair. Aiming at the dune behind a
    // person sends the low-mounted gun under them at close range.
    function person(center, shield) {
      const t = center.sub(start).dot(v1);
      if (t < skip || t >= distance || center.lengthSq() - t * t > 2.2 ** 2) return;
      distance = t;
      shielded = shield;
    }
    for (const [, rp] of remotePlayers) {
      if (rp.dead || rp.data.vehicle) continue;
      v3.copy(rp.mesh.position).y += 2.6;
      person(v3, rp.data.shieldActive);
    }
    if (!mp.connected) {
      for (const dummy of [trainingDummy, ...shieldedDummies, ...npcs]) {
        if (dummy && !dummy.dead) person(dummy.targetPivot.getWorldPosition(v3), dummy.shieldActive);
      }
    }
    target.copy(start).addScaledVector(v1, distance);
    warning.hidden = !shielded;
    if (shielded) warning.textContent = craft.weapon === "lasgun" ? `SHIELD · ${ThopterKit.backfirePercent}% BACKFIRE` : "SHIELDED";

    muzzleOf(craft, 0, muzzle).lerp(muzzleOf(craft, 1, v3), 0.5);
    gunDir.subVectors(target, muzzle).normalize();
    const yaw = craft.yaw + clamp(wrap(Math.atan2(gunDir.x, gunDir.z) - craft.yaw), -CONFIG.raptorGunYaw, CONFIG.raptorGunYaw);
    const pitch = clamp(Math.asin(clamp(gunDir.y, -1, 1)), -CONFIG.raptorGunDown, CONFIG.raptorGunUp);
    gunDir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    turnGuns(craft, gunDir);
  }

  function turnGuns(craft, direction) {
    const { body, guns } = mounts.get(craft);
    body.getWorldQuaternion(q1).invert().multiply(q2.setFromUnitVectors(FORWARD, direction));
    for (const gun of guns) gun.pivot.quaternion.copy(q1);
  }

  function launch(craft, direction, shot) {
    const mount = mounts.get(craft);
    const gun = mount.guns[mount.next];
    muzzleOf(craft, mount.next, v3);
    mount.next = 1 - mount.next;
    gun.kick = 1;
    gun.flash.visible = true;
    gun.flash.scale.setScalar(0.85 + Math.random() * 0.35);
    craftFX.muzzle(v3, craft === flight.pilot);
    gun.flash.rotation.z = Math.random() * Math.PI;
    if (darts.length >= MAX_DARTS) darts.shift();
    darts.push({ shooter: craft, position: v3.clone(), direction: direction.clone(), travelled: 0, shot });
    sfx.raptorGun.play({ volumeMultiplier: craft === flight.pilot ? 1 : loudness(v3) });
  }

  function shoot(craft) {
    shotId += 1;
    craft.ammo--;
    if (!craft.ammo) flight.say("Guns empty · Land on a home pad to reload");
    craft.heat = Math.min(1, craft.heat + CONFIG.raptorGunHeat);
    craft.quiet = 0;
    if (craft.heat >= 1) {
      craft.jammed = true;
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
    const hull = flight.hitTest(start, end, 0.6, dart.shooter);
    if (hull) {
      // Preserve the forgiving combat box. Place the flash on visible armor
      // when the ray also intersects the detailed hull inside it.
      const contact = raycastHull(hull.craft, start, dart.direction, hull.distance + 25);
      at.copy(start).addScaledVector(dart.direction, contact?.distance ?? hull.distance);
      craftFX.impact(at, v3.copy(dart.direction).negate(), true);
      // The struck pilot hears the hit when the server confirms damage.
      if (hull.craft !== flight.pilot) sfx.armorHit.play({ volumeMultiplier: loudness(at) });
      if (dart.shot) {
        if (mp.connected) mp.emit("raptorHit", { shot: dart.shot, craftId: hull.craft.id });
        else flight.strike(hull.craft, "raptorGuns", CONFIG.raptorGunHullDamage);
        state.hitMarkerTimer = 0.1;
      }
      return true;
    }
    if (!dart.shot) return false; // other pilots' rounds only produce effects here
    for (const [, rp] of remotePlayers) {
      if (rp.dead || rp.data.vehicle) continue;
      at.copy(rp.mesh.position).y += 2.8;
      if (!segmentHitsSphere(start, end, at, 2)) continue;
      if (rp.data.shieldActive) triggerRemoteShieldBlockFeedback(rp, at);
      else {
        mp.emit("raptorHit", { shot: dart.shot, targetId: rp.data.id });
        state.hitMarkerTimer = 0.1;
        sfx.maulaImpact.play({ volumeMultiplier: 0.9, playbackRate: 1.3 });
      }
      return true;
    }
    for (const dummy of [trainingDummy, ...shieldedDummies, ...npcs]) {
      if (!dummy || dummy.dead) continue;
      dummy.targetPivot.getWorldPosition(at);
      if (!segmentHitsSphere(start, end, at, 1.8)) continue;
      if (shieldedDummies.includes(dummy)) dummy.shieldHitFlash = 1;
      else hitTarget(dummy, 0.6, CONFIG.raptorGunFootDamage, { deathKind: "raptorGuns", deathOrigin: start });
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
      if (strikeTargets(dart, start, end)) stop = true;
      else if (surface) {
        stop = true;
        if (surface === "sand") {
          sandSpurt(end.x, end.y, end.z);
          if (dart.shot && !mp.connected) sandNoise(end.x, end.z);
        } else {
          triggerMaulaDustPuff(end, normal || v3.set(0, 1, 0));
          craftFX.impact(end, normal || v3.set(0, 1, 0), false);
          sfx.armorHit.play({ volumeMultiplier: loudness(end) * 0.32, playbackRate: 0.63 });
        }
      }
      dart.position.copy(end);
      dart.travelled += step;
      if (stop || !isInsideWorldBounds(end.x, end.z, 4)) darts.splice(i, 1);
    }
    halos.count = streaks.count = darts.length;
    darts.forEach((dart, i) => {
      q1.setFromUnitVectors(FORWARD, dart.direction);
      const length = Math.min(1, dart.travelled / TRACER);
      v1.copy(dart.position).addScaledVector(dart.direction, -TRACER * length * 0.5);
      streaks.setMatrixAt(i, matrix.compose(v1, q1, unit.set(1, 1, Math.max(0.01, length))));
    });
    streaks.instanceMatrix.needsUpdate = true;
  }

  // ── The thumper ──
  // Where it would land if let go now, for the sight.
  function updateMark(craft) {
    const show = Boolean(craft && craft === aimingDrop && craft.thumper && craft.mode !== "landed" && ready());
    mark.visible = cross.visible = show;
    if (!show) { aimingDrop = null; return; }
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

  function aimThumper() {
    const craft = pilotCraft();
    if (!craft?.thumperRack || !ready()) { if (flight.piloting && ready()) flight.say("This craft carries no thumper"); return false; }
    if (craft.mode === "landed") { flight.say("Take off to drop the thumper"); return false; }
    if (!craft.thumper) { flight.say("No thumper · Add one at Arrakeen"); return false; }
    aimingDrop = craft;
    return true;
  }

  function releaseThumper(cancel = false) {
    const craft = pilotCraft();
    if (cancel || !craft || craft !== aimingDrop) { aimingDrop = null; return false; }
    updateMark(craft); // even a quick tap can finish between frames
    if (!aimingDrop) return false;
    aimingDrop = null;
    mark.visible = cross.visible = false;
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
        c.quiet += delta;
        if (c.quiet > CONFIG.raptorGunCoolDelay) c.heat = Math.max(0, c.heat - (delta * CONFIG.raptorGunCoolRate));
        if (c.jammed && c.heat <= CONFIG.raptorGunReadyHeat) c.jammed = false;
      } else if (!c.occupant) Object.assign(c, { heat: 0, jammed: false });
      if (mount.canister) mount.canister.visible = c.thumper;
      for (const gun of mount.guns) {
        gun.kick = Math.max(0, gun.kick - (delta * 10));
        gun.flash.visible = gun.kick > 0.4;
        gun.pivot.position.z = PIVOT.z - (gun.kick * 0.21);
      }
    }
    if (craft !== lastCraft) { held = beamHeld = false; lastCraft = craft; hadThumper = craft?.thumper; }

    // Carry fractional frame time through a burst to keep the same cadence at low FPS.
    wait = wait > 0 ? wait - delta : 0;
    const armed = Boolean(craft) && craft.mode !== "landed";
    if (!armed || !ready() || aimingDrop || craft.weapon !== "lasgun" || craft.shield.active ||
        !craft.payload || !craft.fuel || performance.now() < state.lasgunLockUntil) beamHeld = false;
    if (craft) {
      craft.model.group.updateWorldMatrix(true, true);
      if (armed) aim(craft);
      else turnGuns(craft, gunDir.set(Math.sin(craft.yaw), 0, Math.cos(craft.yaw)));
      if (beamHeld && !craft.cooldown) ordnance.fire(craft, gunDir);
      if (held && armed && !aimingDrop && ready() && craft.fuel && craft.ammo && !craft.jammed && wait <= 0) {
        wait += 1 / CONFIG.raptorGunRate;
        shoot(craft);
      }
      if (craft.thumper && !hadThumper) flight.say("Thumper loaded");
      hadThumper = craft.thumper;
    }
    updateMark(craft);
    ordnance.update(delta, aimingDrop ? null : craft, muzzle, gunDir);
    updateDarts(delta);
    updateFalling(delta);
    sight.classList.toggle("show", armed && !aimingDrop);
    ui.hitMarker.classList.toggle("guns", armed);
    if (!armed && ui.hitMarker.style.left) {
      ui.hitMarker.style.left = ui.hitMarker.style.top = "";
    }
    if (armed) {
      v1.copy(muzzle).addScaledVector(gunDir, Math.max(30, muzzle.distanceTo(target))).project(camera);
      ui.hitMarker.style.left = sight.style.left = `${((v1.x * 0.5) + 0.5) * 100}%`;
      ui.hitMarker.style.top = sight.style.top = `${((-v1.y * 0.5) + 0.5) * 100}%`;
      sight.style.setProperty("--heat", `${Math.round(craft.heat * 360)}deg`);
      sight.classList.toggle("jammed", craft.jammed);
    }
  }

  return {
    update,
    aimThumper,
    releaseThumper,
    get aimingDrop() { return Boolean(aimingDrop); },
    dropThumper() { return aimThumper() && releaseThumper(); },
    ordnance,
    get cooldown() { return flight.pilot?.cooldown || 0; },
    secondary() {
      const craft = pilotCraft();
      if (!craft || !ready() || aimingDrop) return;
      if (craft.mode !== "landed") aim(craft);
      const fired = ordnance.fire(craft, gunDir);
      beamHeld = Boolean(fired && craft.weapon === "lasgun");
    },
    releaseSecondary() { beamHeld = false; },
    pull() {
      if (flight.passenger) return false;
      const craft = pilotCraft();
      if (!craft || !ready()) { if (flight.piloting && ready()) flight.say("This craft is unarmed"); return false; }
      if (craft.mode === "landed") { flight.say("Take off to fire"); return false; }
      if (!craft.ammo || !craft.fuel) { flight.say("Land on a home pad to resupply"); return false; }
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
      const craft = flight.combatants.find((c) => c.armed && c.occupant === id);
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
      else if (reason === "empty") flight.say("No thumper · Add one at Arrakeen");
    },
  };
}
