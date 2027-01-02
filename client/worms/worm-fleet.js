// Every worm the server reports. Each has its own body, breach visuals, reins and network state.
// The single-worm values the rest of the page reads (worm, state.wormNet*, state.wormTarget,
// wormRide.riderId) follow the "focus" worm: the one this player rides, is being eaten by, or is
// otherwise closest to trouble with. Solo play has one worm and only ever uses the first record.
import * as THREE from "three";
import { CONFIG, IS_MOBILE } from "../config.js";
import { createWormBody } from "../effects/fx.js";
import { emitNoiseImpulse } from "./noise.js";
import { beginWakes, updateWake } from "./sand-wake.js";
import { drawSandFlow } from "./sand-funnel.js";
import { glider, mp, state, worm, wormRide } from "../state.js";
import { getSurfaceType, isInsideWorldBounds, sampleGroundHeight } from "../world/arrakis/terrain.js";
import { createWormHazard } from "./worm-breach.js";
import { startLocalRide, stopLocalRide } from "./worm-ride.js";
import { broadcastWormRadio, isLocalWormDeathPhase, wormNetTarget, wormProximity } from "./worm.js";

let breachStyle, dustFX, player, rideReins, scene, sfx, wormBody, wormHazard, wormMaterials;
export function configureWormFleet(dependencies) {
  ({ breachStyle, dustFX, player, rideReins, scene, sfx, wormBody, wormHazard, wormMaterials } = dependencies);
}

export function buildWormBody(scene, materials, size = 1) {
  return createWormBody(scene, {
    materials, groundHeight: sampleGroundHeight, shadows: CONFIG.shadowEnabled,
    segments: IS_MOBILE ? 14 : 20, size,
  });
}

const BREACH_STYLES = ["rise", "lunge", "gulp"];
const records = new Map(); // worm id -> record
let focus = null;
let listed = false; // this connection has sent the whole list, so the old one-worm message is redundant

function createRecord(id, size) {
  // The first worm keeps the body, hazard and reins the page has always had.
  const first = id === 0;
  return {
    id, size: first ? 1 : size, range: null,
    position: new THREE.Vector3(), velocity: new THREE.Vector3(),
    state: "off_map", phase: "idle", timer: 0, cooldown: 0, noisePressure: 0,
    target: new THREE.Vector3(), netTarget: { x: 0, z: 0, glide: false }, targetHotspot: null,
    style: first ? breachStyle : { kind: "rise", dirX: 1, dirZ: 0, lean: 0 },
    hazard: first ? wormHazard : createWormHazard(scene, wormMaterials, size),
    body: first ? wormBody : buildWormBody(scene, wormMaterials, size),
    reins: first ? rideReins : null, // made the first time someone rides it
    riderId: null, rideSeat: 0, rideLeft: 0, stun: 0,
    visualsEnabled: true,
  };
}

// The server no longer has this worm (or it changed size): take its meshes out and free what
// only it used. Bodies share their geometry and every worm shares the plate, lip and tooth materials.
function removeRecord(r) {
  if (r.id === 0) return;
  const shared = new Set(Object.values(wormMaterials));
  scene.remove(r.body.group, r.hazard.group);
  r.body.group.traverse(o => { if (o.isInstancedMesh) o.dispose(); });
  r.hazard.group.traverse(o => {
    if (!o.isMesh) return;
    o.geometry.dispose();
    if (o.isInstancedMesh) o.dispose();
    for (const m of [].concat(o.material)) if (!shared.has(m)) m.dispose();
  });
  if (r.reins) {
    scene.remove(...r.reins.ropes, ...r.reins.hooks);
    r.reins.ropes[0].geometry.dispose(); r.reins.ropes[0].material.dispose();
    r.reins.hooks[0].geometry.dispose(); r.reins.hooks[0].material.dispose();
  }
  records.delete(r.id);
  if (focus === r) focus = null;
}

export function wormRecord(id = 0, size) {
  let r = records.get(id);
  if (r && id !== 0 && size != null && Math.abs(r.size - size) > 0.001) { removeRecord(r); r = null; }
  if (!r) { r = createRecord(id, size ?? 1); records.set(id, r); }
  return r;
}

export function wormRecords() {
  if (!records.size) wormRecord(0);
  return records.values();
}

export function focusWorm() {
  return focus ?? (focus = wormRecord(0));
}

// Smaller means it matters more to this player right now.
function relevance(r) {
  const p = player.position;
  if (r.phase !== "idle") return Math.hypot(p.x - r.target.x, p.z - r.target.z) - 120;
  if (r.state !== "off_map") {
    return Math.min(Math.hypot(p.x - r.position.x, p.z - r.position.z), r.body.distanceTo(p.x, p.z));
  }
  return 1e6 - (r.noisePressure * 1000); // all underground: the one that hears the most
}

export function refocusWorms() {
  const mine = wormRide.active ? records.get(wormRide.wormId)
    : isLocalWormDeathPhase() ? records.get(state.wormDevourId) : null;
  if (mine) return (focus = mine);
  let best = focusWorm();
  let bestScore = relevance(best) - 60; // do not flicker between two worms at similar range
  for (const r of records.values()) {
    const score = relevance(r);
    if (score < bestScore) { best = r; bestScore = score; }
  }
  return (focus = best);
}

// Copy the focus worm into the values the HUD, camera, riding and mount prompt read.
export function mirrorFocusWorm() {
  const f = focusWorm();
  worm.position.copy(f.position);
  worm.velocity.copy(f.velocity);
  worm.noisePressure = f.noisePressure;
  worm.targetHotspot = f.targetHotspot;
  state.wormNetState = f.state;
  state.wormNetPhase = f.phase;
  state.wormNetTimer = f.timer;
  state.wormNetCooldown = f.cooldown;
  state.wormTarget.copy(f.target);
  wormNetTarget.x = f.netTarget.x;
  wormNetTarget.z = f.netTarget.z;
  wormNetTarget.glide = f.netTarget.glide;
  wormRide.riderId = f.riderId;
  if (f.rideSeat > 0) wormRide.seat = f.rideSeat;
}

function applySync(r, data, restoring) {
  // A snapshot tells us what is already happening. Its warning and breach
  // sounds belong to the original transition, before this connection began.
  const prevPhase = restoring ? data.phase : r.phase;
  const prevState = restoring ? data.state : r.state;
  r.state = data.state ?? r.state;
  // Keep the ride in step with the server even if a ride event was missed.
  r.riderId = data.riderId || null;
  if (data.rideSeat > 0) r.rideSeat = data.rideSeat;
  r.rideLeft = data.rideLeft ?? 0;
  r.stun = data.stun || 0;
  const selfId = mp.socket?.id;
  if (selfId && data.riderId === selfId) {
    if (wormRide.active && wormRide.wormId === r.id) wormRide.left = data.rideLeft ?? wormRide.left;
    else if (!wormRide.active) startLocalRide(data.rideLeft, data.rideSeat, r.id);
  } else if (wormRide.active && mp.connected && wormRide.wormId === r.id) {
    stopLocalRide("lost");
  }
  r.phase = data.phase ?? r.phase;
  r.timer = typeof data.timer === "number" ? data.timer : r.timer;
  if (data.breach && BREACH_STYLES.includes(data.breach.style)
      && Number.isFinite(data.breach.dirX) && Number.isFinite(data.breach.dirZ)) {
    r.style.kind = data.breach.style;
    r.style.dirX = data.breach.dirX;
    r.style.dirZ = data.breach.dirZ;
  }
  r.cooldown = typeof data.cooldown === "number" ? data.cooldown : r.cooldown;
  if (isLocalWormDeathPhase() && state.wormDevourId === r.id && (data.phase === "devour" || data.phase === "recover")) {
    state.wormPhase = data.phase;
    state.wormTimer = typeof data.timer === "number" ? data.timer : state.wormTimer;
    state.wormCooldown = typeof data.cooldown === "number" ? data.cooldown : state.wormCooldown;
  }
  if (data.target) {
    const targetX = data.target.x ?? r.target.x;
    const targetZ = data.target.z ?? r.target.z;
    r.netTarget.x = targetX;
    r.netTarget.z = targetZ;
    // During the warning the circle glides to each update; any other time it snaps.
    r.netTarget.glide = data.phase === "warning"
      && Math.hypot(targetX - r.target.x, targetZ - r.target.z) < 40;
    if (!r.netTarget.glide) r.target.set(targetX, sampleGroundHeight(targetX, targetZ), targetZ);
  }
  if (typeof data.noisePressure === "number") r.noisePressure = data.noisePressure;
  if (data.position) {
    r.position.x = data.position.x ?? r.position.x;
    r.position.z = data.position.z ?? r.position.z;
    r.position.y = sampleGroundHeight(r.position.x, r.position.z);
  }
  if (data.velocity) r.velocity.set(data.velocity.x ?? r.velocity.x, 0, data.velocity.z ?? r.velocity.z);
  if (data.targetHotspot) {
    r.targetHotspot ??= new THREE.Vector3();
    r.targetHotspot.x = data.targetHotspot.x ?? r.targetHotspot.x;
    r.targetHotspot.z = data.targetHotspot.z ?? r.targetHotspot.z;
    r.targetHotspot.y = sampleGroundHeight(r.targetHotspot.x, r.targetHotspot.z);
  } else {
    r.targetHotspot = null;
  }
  const near = wormProximity(r.target);
  if (mp.connected && prevPhase !== r.phase && near > 0) {
    if (r.phase === "warning") {
      sfx.wormWarning.play({ volumeMultiplier: near });
    } else if (r.phase === "breach") {
      sfx.wormBreach.play({ volumeMultiplier: near });
      emitNoiseImpulse(0.32 * near);
    }
  }
  // With several worms the radio only reports the ones coming this player's way.
  const at = r.targetHotspot || r.position;
  const heard = records.size === 1 || Math.hypot(player.position.x - at.x, player.position.z - at.z) < 800;
  if (mp.connected && prevState !== r.state && heard) {
    if (prevState === "off_map" && r.state === "inbound") {
      broadcastWormRadio("Radio: worm sign. Contact inbound.");
    } else if (prevState !== "hunting" && r.state === "hunting") {
      broadcastWormRadio("Radio: worm sign. It's under the dunes.");
    }
  }
  if (typeof data.worldTime === "number") {
    if (state.serverWorldTimeBase === null || data.worldTime >= (state.serverWorldTimeBase - 0.05)) {
      state.serverWorldTimeBase = data.worldTime;
      state.serverWorldTimeStamp = performance.now() * 0.001;
    }
  }
}

// The one-worm message every server sends. Ignored once the whole list has arrived.
export function applyNetworkWorm(data, restoring = false) {
  if (!data || listed) return;
  applySync(wormRecord(data.wormId ?? 0), data, restoring);
  refocusWorms();
  mirrorFocusWorm();
}

// The whole list: one entry per worm, with its id, size and home range.
export function applyNetworkWorms(list, restoring = false) {
  if (!Array.isArray(list) || !list.length) return;
  listed = true;
  const ids = new Set();
  for (const data of list) {
    const id = data.id ?? data.wormId ?? 0;
    ids.add(id);
    const r = wormRecord(id, Number.isFinite(data.size) ? data.size : 1);
    r.range = data.range || null;
    applySync(r, data, restoring);
  }
  for (const r of [...records.values()]) if (!ids.has(r.id)) removeRecord(r);
  refocusWorms();
  mirrorFocusWorm();
}

export function restoreWorms({ worm, worms }) {
  if (worms?.length) applyNetworkWorms(worms, true);
  else applyNetworkWorm(worm, true);
}

// A ride starting or ending on one worm.
export function applyNetworkWormRide(data, selfId) {
  const r = wormRecord(data.wormId ?? 0);
  r.riderId = data.riderId || null;
  if (data.seat > 0) r.rideSeat = data.seat;
  if (data.riderId && data.riderId === selfId) startLocalRide(data.maxSeconds, Number(data.seat), r.id);
  else if (!data.riderId && data.lastRiderId === selfId) stopLocalRide(data.reason, data.vx, data.vz);
  refocusWorms();
  mirrorFocusWorm();
}

// Two worms hit each other. Only someone riding one of them is told about it here.
export function applyNetworkWormJolt(data) {
  if (!data || !wormRide.active || !Array.isArray(data.wormIds) || !data.wormIds.includes(wormRide.wormId)) return;
  const headOn = data.kind === "headon";
  state.wormShake = Math.max(state.wormShake, CONFIG.wormShakeBreach * (headOn ? 1.3 : 0.7));
  sfx.wormBreach.play({ volumeMultiplier: headOn ? 0.9 : 0.5 });
  wormRide.note = headOn ? "The worms collide" : "The worm is knocked off its line";
  wormRide.noteTimer = 3;
}

// The connection dropped: as far as this page knows nobody is riding and every worm is down.
// The records are kept for when the server answers again; solo play only uses the first.
export function resetWormList() {
  listed = false;
  for (const r of records.values()) {
    r.riderId = null;
    r.state = "off_map";
    r.phase = "idle";
    r.velocity.set(0, 0, 0);
    r.hazard.group.visible = false;
  }
  focus = null;
}

export function isWormRider(playerId) {
  for (const r of records.values()) if (r.riderId === playerId) return true;
  return false;
}

// The worm a player is riding, if this page is drawing it: { body, seat }.
export function riderMount(playerId) {
  for (const r of records.values()) {
    if (r.riderId === playerId && r.body.group.visible) return r;
  }
  return null;
}

// Height of the highest worm back over (x, z), or -Infinity where there is none.
export function wormTopAt(x, z) {
  let top = -Infinity;
  for (const r of wormRecords()) top = Math.max(top, r.body.topAt(x, z));
  return top;
}

const tempWakePoint = new THREE.Vector3();
// Keep the last visible trajectory briefly when the rider lifts away.
// Only the mesh and spray coast. The ride ends as soon as the pilot jumps.
const coastPosition = new THREE.Vector3();
const coastVelocity = new THREE.Vector3();
const departingBody = { position: coastPosition, velocity: coastVelocity };
let coastLeft = 0;
let coastRecord = null;

// The worms under way: plates arc out of the sand and throw dust where they cut it.
export function drawWorms(delta) {
  beginWakes();
  const online = mp.connected;
  const focused = focusWorm();
  for (const r of wormRecords()) {
    if (!online && r.id !== 0) { // left over from a connection: let it sink out of sight
      r.body.update(delta, r.position, r.velocity, false);
      r.hazard.group.visible = false;
      continue;
    }
    // Solo play: the first record draws the page's own worm.
    const source = online ? r : worm;
    const wormState = online ? r.state : worm.state;
    const wormPhase = !online || (isLocalWormDeathPhase() && state.wormDevourId === r.id) ? state.wormPhase : r.phase;
    const travelling = wormPhase === "idle"
      && (wormState === "inbound" || wormState === "hunting" || wormState === "retreat" || wormState === "ridden");
    let body = source;
    let visible = travelling;
    if (r === (wormRide.active ? focused : coastRecord)) {
      if (wormRide.active && glider.enabled) {
        coastPosition.copy(source.position);
        coastVelocity.copy(source.velocity);
        coastLeft = 1.35;
        coastRecord = r;
      } else if ((!glider.active && !glider.wormLeap) || travelling) {
        coastLeft = 0;
      }
      const departing = (glider.active || glider.wormLeap) && coastLeft > 0;
      if (departing) {
        coastLeft -= delta;
        const x = coastPosition.x + coastVelocity.x * delta;
        const z = coastPosition.z + coastVelocity.z * delta;
        if (!isInsideWorldBounds(x, z, 10) || getSurfaceType(x, z) === "rock") {
          coastLeft = Math.min(coastLeft, 0.45);
          coastVelocity.set(0, 0, 0);
        }
        coastPosition.addScaledVector(coastVelocity, delta);
        body = departingBody;
      }
      visible = travelling || (departing && coastLeft > 0.45);
    }
    const approaching = travelling && (wormState === "inbound" || wormState === "hunting");
    updateWake(r, source, approaching, delta);
    if (approaching) visible = false;
    const wormBody = r.body;
    const cuts = wormBody.update(delta, body.position, body.velocity, visible,
      r === focused && (wormRide.canMount || wormRide.chase > 0));
    const wormSpeed = Math.hypot(body.velocity.x, body.velocity.z);
    for (const cut of cuts) {
      if (Math.random() > delta * (6 + (wormSpeed * 0.22))) continue;
      const side = Math.random() < 0.5 ? -1 : 1;
      const sideX = -wormBody.heading.z * side;
      const sideZ = wormBody.heading.x * side;
      const reach = cut.girth * (0.7 + (Math.random() * 0.5));
      dustFX.emit(
        cut.x + (sideX * reach), cut.y + 0.5 + (Math.random() * cut.girth * 0.5 * cut.exposure), cut.z + (sideZ * reach),
        (sideX * (5 + (Math.random() * 9))) + (body.velocity.x * 0.25),
        4 + (Math.random() * 9),
        (sideZ * (5 + (Math.random() * 9))) + (body.velocity.z * 0.25),
        { size: 7 + (Math.random() * 6), grow: 22 + (Math.random() * 16), life: 2.6 + (Math.random() * 1.8), alpha: 0.34, drag: 0.9, gravity: 1.2 }
      );
    }

    // Bow wave: at speed the head ploughs a sheet of sand off both flanks, heavier with a rider driving it.
    if (visible && wormBody.surfaced > 0.5 && wormSpeed > 8) {
      const drive = wormState === "ridden" ? 1.5 : 1;
      const count = Math.min(10, Math.floor((wormSpeed * 0.8 * drive * delta) + Math.random()));
      wormBody.riderPoint(tempWakePoint);
      const hx = wormBody.heading.x;
      const hz = wormBody.heading.z;
      for (let i = 0; i < count; i += 1) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const sx = -hz * side;
        const sz = hx * side;
        const along = -18 + (Math.random() * 48);
        const out = (wormBody.radius * 0.86) + (Math.random() * 12);
        const x = tempWakePoint.x + (hx * along) + (sx * out);
        const z = tempWakePoint.z + (hz * along) + (sz * out);
        const push = 10 + (Math.random() * 14);
        dustFX.emit(
          x, sampleGroundHeight(x, z) + 0.4 + (Math.random() * 2), z,
          (sx * push) + (body.velocity.x * 0.32), 9 + (Math.random() * 13), (sz * push) + (body.velocity.z * 0.32),
          { size: 9 + (Math.random() * 7), grow: 34 + (Math.random() * 22), life: 2.8 + (Math.random() * 1.8), alpha: 0.4, drag: 1.0, gravity: 3.2 }
        );
      }
    }

    // Breach: sand thrown up around the hole, driven by the same value the old dust cone used.
    const hazard = r.hazard;
    if (hazard.group.visible) {
      const intensity = hazard.dust.material.opacity;
      const holeRadius = Math.max(8, hazard.holeDisk.scale.x);
      const count = Math.min(14, Math.floor((intensity * 190 * delta) + Math.random()));
      const origin = hazard.group.position;
      drawSandFlow(origin, r.size, wormPhase, online ? r.timer : state.wormTimer, delta);
      for (let i = 0; i < count; i += 1) {
        const angle = Math.random() * Math.PI * 2;
        const radius = holeRadius * (0.72 + (Math.random() * 0.4));
        const out = 4 + (Math.random() * 14);
        dustFX.emit(
          origin.x + (Math.cos(angle) * radius), origin.y + 0.5 + (Math.random() * 3), origin.z + (Math.sin(angle) * radius),
          Math.cos(angle) * out, 12 + (Math.random() * 30 * (0.4 + intensity)), Math.sin(angle) * out,
          { size: 8 + (Math.random() * 8), grow: 26 + (Math.random() * 22), life: 2.4 + (Math.random() * 2.2), alpha: 0.2 + (intensity * 0.4), drag: 1.1, gravity: 5 }
        );
      }
    }
  }
}
