// How a figure falls when it dies. The body becomes linked points that gravity pulls and the
// ground stops, with joint limits, and muscles that hold the pose briefly and then let go.
// The source of the death sets the push; it never depends on who died. Visual only: the server
// decides deaths, and each page runs its own fall.
import * as THREE from "three";
import { drawArm, relaxHand, solveFigure } from "./arms.js";
import { getWorldCollisionHitNormal, raycastWorldCollision } from "../world/collision.js";
import { CONFIG } from "../config.js";
import { NECK } from "./head.js";
import { drawLeg, HIP_Y, SOLE, WAIST_Y } from "./legs.js";
import { burnAway } from "../weapons/lasgun-death.js";
import { dustFX, scene } from "../main.js";
import { getSurfaceType, samplePlayerGroundHeight } from "../world/arrakis/terrain.js";

// push: speed away from the attacker (or ahead, with none) for shoulders and hips. twist: extra on
// one shoulder. drop: downward speed at impact. carry: how much of the walk or fall speed is kept.
// hold: seconds until the legs give way. tone: seconds until the muscles let go. thrown: the feet
// leave the ground too. spin: tumbling, radians a second. shake: seconds of convulsions. wind: how
// hard the storm drags it. burn: seconds until the body turns to ash. swallow: taken by the worm.
const SOURCES = {
  crush: { away: true, shoulders: 3, hips: 1, head: 2, twist: 2, lift: 0, drop: 16, carry: 0.4, hold: 0, tone: 0.14 },
  crumple: { away: true, shoulders: 3, hips: 1, head: 2, twist: 1, lift: 0, drop: 0, carry: 0.6, hold: 0.4, tone: 0.4 },
  knife: { away: true, shoulders: 7, hips: 2, head: 9, twist: 6, lift: 0, drop: 0, carry: 0.5, hold: 0.5, tone: 0.5 },
  poison: { away: false, shoulders: 2.5, hips: 0, head: 4, twist: 1.5, lift: 0, drop: 0, carry: 0.4, hold: 0.85, tone: 1.1, shake: 1.5 },
  rifle: { away: true, shoulders: 17, hips: 7, head: 10, twist: 9, lift: 2, drop: 0, carry: 0.6, hold: 0.22, tone: 0.22 },
  guns: { away: true, shoulders: 21, hips: 13, head: 14, twist: 8, lift: 4, drop: 0, carry: 0.6, hold: 0.1, tone: 0.18 },
  cannon: { away: true, shoulders: 30, hips: 24, head: 26, twist: 6, lift: 10, drop: 0, carry: 0.6, hold: 0, tone: 0.12, thrown: true, spin: -4.5 },
  blast: { away: true, shoulders: 21, hips: 21, head: 21, twist: 5, lift: 23, drop: 0, carry: 0.6, hold: 0, tone: 0.15, thrown: true, spin: 5 },
  atomic: { away: true, shoulders: 34, hips: 34, head: 34, twist: 4, lift: 17, drop: 0, carry: 0.3, hold: 0, tone: 0.1, thrown: true, spin: 6, burn: 0.38 },
  lasgun: { away: true, shoulders: 5, hips: 1, head: 6, twist: 3, lift: 0, drop: 0, carry: 0.5, hold: 0.18, tone: 0.5, burn: 0.34 },
  storm: { away: false, shoulders: 15, hips: 9, head: 13, twist: 5, lift: 5, drop: 0, carry: 0.6, hold: 0.1, tone: 0.3, wind: 34 },
  worm: { away: false, shoulders: 1, hips: 4, head: 0, twist: 1, lift: 0, drop: 0, carry: 0, hold: 0, tone: 0.12, thrown: true, spin: -2, swallow: true },
  maula: { away: true, shoulders: 13, hips: 5, head: 7, twist: 5, lift: 2, drop: 0, carry: 0.6, hold: 0.32, tone: 0.3 },
  fall: { away: false, shoulders: 6, hips: 1, head: 8, twist: 2, lift: 0, drop: 20, carry: 0.7, hold: 0.16, tone: 0.3 },
};
// What the server, the weapons and the hazards call each cause.
const NAMES = {
  raptorGuns: "guns", patrol: "guns", explosion: "blast", missile: "blast", mine: "blast", lance: "blast", hammer: "blast",
  fire: "blast", crash: "blast", ram: "blast", atomic_holtzman: "atomic",
};
const WIND_SECONDS = 2.2;

// Left is the figure's +X. The last two are the ends of the dropped weapon.
const HEAD = 0, SL = 1, SR = 2, HL = 3, HR = 4, PACK = 5, EL = 6, ER = 7, WL = 8, WR = 9,
  KL = 10, KR = 11, AL = 12, AR = 13, GA = 14, GB = 15;
const RADIUS = [0.34, 0.3, 0.3, 0.32, 0.32, 0.2, 0.17, 0.17, 0.13, 0.13, 0.2, 0.2, 0.2, 0.2, 0.08, 0.08];
const LIGHT = [1, 0.5, 0.5, 0.4, 0.4, 0.6, 1.5, 1.5, 2, 2, 0.9, 0.9, 1.3, 1.3, 1, 1]; // inverse mass
const LIMBS = [HEAD, EL, ER, WL, WR, KL, KR, AL, AR]; // what muscle tone holds in place
// [a, b, least, most]
const SPINE = Math.hypot(0.427, 1.56), CROSS = Math.hypot(0.933, 1.56);
const LINKS = [
  [SL, SR, 1.36, 1.36], [HL, HR, 0.506, 0.506],
  [SL, HL, SPINE * 0.86, SPINE], [SR, HR, SPINE * 0.86, SPINE], [SL, HR, CROSS * 0.88, CROSS], [SR, HL, CROSS * 0.88, CROSS],
  [PACK, SL, 1.07, 1.07], [PACK, SR, 1.07, 1.07], [PACK, HL, 1.05, 1.35], [PACK, HR, 1.05, 1.35],
  [HEAD, SL, 0.9, 0.98], [HEAD, SR, 0.9, 0.98], [HEAD, PACK, 1.0, 1.55], [HEAD, HL, 1.85, 9], [HEAD, HR, 1.85, 9],
  [SL, EL, 0.9, 0.9], [SR, ER, 0.9, 0.9], [EL, WL, 0.84, 0.84], [ER, WR, 0.84, 0.84],
  [HL, KL, 1.15, 1.15], [HR, KR, 1.15, 1.15], [KL, AL, 1.105, 1.105], [KR, AR, 1.105, 1.105],
  // Nothing folds flat or passes through the rest of the body.
  [SL, WL, 0.75, 9], [SR, WR, 0.75, 9], [HL, AL, 0.95, 9], [HR, AR, 0.95, 9],
  [KL, KR, 0.4, 9], [AL, AR, 0.34, 9], [KL, SL, 1.05, 9], [KR, SR, 1.05, 9], [KL, HR, 0.75, 9], [KR, HL, 0.75, 9],
  [EL, PACK, 0.85, 9], [ER, PACK, 0.85, 9], [WL, PACK, 0.75, 9], [WR, PACK, 0.75, 9],
  [WL, HL, 0.45, 9], [WR, HR, 0.45, 9], [WL, HR, 0.45, 9], [WR, HL, 0.45, 9], [WL, HEAD, 0.5, 9], [WR, HEAD, 0.5, 9],
];
const STEP = 1 / 120, PASSES = 8;
const GRIP = 0.74;       // sand friction: slip faces steeper than this let a body slide
const STILL = 0.08;      // movement in 0.4 s that counts as lying still
const STAND = HIP_Y - SOLE; // hips above the soles

const { clamp, smoothstep } = THREE.MathUtils;
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = vec(0, 1, 0);
const tA = vec(), tB = vec(), tC = vec(), tD = vec(), tX = vec(), tY = vec(), tZ = vec();
const hipMid = vec(), shoulderMid = vec(), pelvisX = vec(), pelvisY = vec(), pelvisZ = vec();
const tMatrix = new THREE.Matrix4(), tInverse = new THREE.Matrix4(), tQuat = new THREE.Quaternion(), tBox = new THREE.Box3();
const bodies = new Set();

// from: where the harm came from (the middle of the mouth, for the worm). way: which way the wind blows.
export function startDeath(figure, source, { from = null, velocity = null, way = null } = {}) {
  const how = SOURCES[NAMES[source] ?? source] ?? SOURCES.crumple;
  if (!figure.userData.armState) return;
  endDeath(figure);
  bodies.add(figure.userData.deathBody = createBody(figure, how, from, velocity, way));
}

// Stands the figure up again in the pose it had, ready for the walk cycle to take over.
export function endDeath(figure) {
  const body = figure.userData.deathBody;
  if (!body) return;
  bodies.delete(body);
  figure.userData.deathBody = null;
  body.restore();
  solveFigure(figure);
}

export function updateDeaths(delta) {
  for (const body of bodies) body.update(delta);
}

function createBody(figure, how, from, velocity, way) {
  const data = figure.userData;
  const { arms, weapons, rig: armRig, chest } = data.armState;
  const { legs, rig: legRig } = data.legRig;
  const { pelvis, head } = data;
  const moved = [pelvis, chest, head, armRig];
  const saved = moved.map(part => ({ position: part.position.clone(), rotation: part.rotation.clone() }));
  if (data.shieldVisual) data.shieldVisual.group.visible = false;

  // Joints as they were last drawn.
  figure.updateWorldMatrix(true, true);
  const p = RADIUS.map(() => vec());
  const [right, left] = legs;
  for (const [index, joint] of [[HL, left.hip], [HR, right.hip], [KL, left.knee], [KR, right.knee], [AL, left.ankle], [AR, right.ankle]]) {
    p[index].copy(joint).applyMatrix4(legRig.matrixWorld);
  }
  for (const [index, joint] of [[SL, arms.left.shoulder], [SR, arms.right.shoulder], [EL, arms.left.elbow], [ER, arms.right.elbow], [WL, arms.left.wrist], [WR, arms.right.wrist]]) {
    p[index].copy(joint).applyMatrix4(armRig.matrixWorld);
  }
  p[HEAD].set(0, 0.41, 0).applyMatrix4(head.matrixWorld);
  p[PACK].set(0, 0.885, -0.634).applyMatrix4(chest.matrixWorld);

  // The weapon in the hand falls beside the body.
  const weapon = Object.values(weapons).find(w => w.visible) ?? null;
  const drawn = Object.fromEntries(Object.entries(weapons).map(([name, w]) => [name, w.visible]));
  const weaponTurn = new THREE.Quaternion();
  let weaponLength = 1, weaponBase = 0;
  if (weapon) {
    weapon.getWorldQuaternion(weaponTurn);
    weapon.updateWorldMatrix(true, true);
    tInverse.copy(weapon.matrixWorld).invert();
    tBox.makeEmpty();
    weapon.traverseVisible(mesh => {
      if (!mesh.isMesh || mesh.material.transparent) return;
      mesh.geometry.computeBoundingBox();
      tBox.union(mesh.geometry.boundingBox.clone().applyMatrix4(tMatrix.multiplyMatrices(tInverse, mesh.matrixWorld)));
    });
    const scale = weapon.getWorldScale(tA).y;
    weaponBase = tBox.min.y * scale;
    weaponLength = Math.max(0.3, (tBox.max.y - tBox.min.y) * scale);
    tY.set(0, 1, 0).applyQuaternion(weaponTurn);
    weapon.getWorldPosition(p[GA]).addScaledVector(tY, weaponBase);
    p[GB].copy(p[GA]).addScaledVector(tY, weaponLength);
  }
  const count = weapon ? RADIUS.length : GA;
  const links = weapon ? [...LINKS, [GA, GB, weaponLength, weaponLength]] : LINKS;
  // A crouch or a lunge starts with some links shorter or longer than at rest; ease those in.
  const startLength = links.map(([a, b]) => p[a].distanceTo(p[b]));

  // The folded glider hangs from the figure itself; strap it to the back while the body is loose.
  const wing = figure.getObjectByName("Stowed glider");
  const worn = wing && { position: wing.position.clone(), quaternion: wing.quaternion.clone() };
  if (wing) chest.attach(wing);

  // The push, from the source alone.
  const facing = vec(Math.sin(figure.rotation.y), 0, Math.cos(figure.rotation.y));
  const push = vec();
  if (way) push.set(way.x, 0, way.z);
  else if (how.away && from) push.subVectors(figure.position, from).setY(0);
  else if (how.swallow && from) push.subVectors(from, figure.position).setY(0);
  // Farther out, the body slides on the collapsing slope before the ground gives way.
  // Over the center it falls straight in. Snapshot the mouth before the worm moves.
  const slide = how.swallow ? push.length() / CONFIG.wormPullBreachStrength : 0;
  const lipY = how.swallow ? samplePlayerGroundHeight(figure.position.x, figure.position.z, figure.position.y) : 0;
  if (push.lengthSq() < 0.01) push.copy(facing).multiplyScalar(how.away ? -1 : 1);
  push.normalize();
  const speed = p.map(() => vec((velocity?.x ?? 0) * how.carry, Math.min(0, velocity?.y ?? 0) - how.drop, (velocity?.z ?? 0) * how.carry));
  const kick = (index, amount) => { speed[index].addScaledVector(push, amount).y += how.lift; };
  kick(SL, how.shoulders + how.twist);
  kick(SR, how.shoulders);
  kick(PACK, how.shoulders);
  kick(HEAD, how.head);
  for (const index of [HL, HR]) kick(index, how.hips);
  for (const index of [EL, ER, WL, WR]) kick(index, how.shoulders * 0.6);
  if (how.thrown) for (const index of [KL, KR, AL, AR]) kick(index, how.hips);
  else for (const index of [AL, AR]) speed[index].set(0, 0, 0);
  if (how.spin) {
    const middle = vec().addVectors(p[HL], p[HR]).multiplyScalar(0.5);
    const axis = vec().crossVectors(UP, push).multiplyScalar(-how.spin);
    p.forEach((point, i) => { if (i < GA) speed[i].add(tB.crossVectors(axis, tA.subVectors(point, middle))); });
  }
  if (weapon) for (const index of [GA, GB]) speed[index].multiplyScalar(0.5).addScaledVector(push, how.shoulders * 0.4).y = 5;
  const before = p.map((point, i) => point.clone().addScaledVector(speed[i], -STEP));
  const last = p.map(point => point.clone());
  const mark = p.map(point => point.clone());
  const ground = p.map(() => -Infinity);
  const slope = vec(0, 1, 0);

  // Limb positions relative to the chest, which muscle tone pulls towards.
  chestFrame();
  const posture = LIMBS.map(index => tA.subVectors(p[index], shoulderMid) && vec(tA.dot(tX), tA.dot(tY), tA.dot(tZ)));
  const legLength = [p[HL].distanceTo(p[AL]), p[HR].distanceTo(p[AR])];
  let age = 0, rest = 0, lag = 0, watched = 0, asleep = false, puffed = false, gone = false;

  function chestFrame() {
    shoulderMid.addVectors(p[SL], p[SR]).multiplyScalar(0.5);
    hipMid.addVectors(p[HL], p[HR]).multiplyScalar(0.5);
    tX.subVectors(p[SL], p[SR]).normalize();
    tY.subVectors(shoulderMid, hipMid);
    tY.addScaledVector(tX, -tX.dot(tY)).normalize();
    tZ.crossVectors(tX, tY);
  }

  // The pelvis turns about halfway between the spine and the thighs.
  function pelvisFrame() {
    pelvisX.subVectors(p[HL], p[HR]).normalize();
    tA.addVectors(p[KL], p[KR]).multiplyScalar(0.5).sub(hipMid).normalize();
    pelvisY.copy(tY).addScaledVector(tA, -0.45);
    if (pelvisY.lengthSq() < 0.05) pelvisY.copy(tY);
    pelvisY.addScaledVector(pelvisX, -pelvisX.dot(pelvisY)).normalize();
    pelvisZ.crossVectors(pelvisX, pelvisY);
  }

  function link(a, b, least, most, stiffness = 1) {
    tA.subVectors(p[b], p[a]);
    const length = tA.length() || 0.0001;
    const wanted = clamp(length, least, most);
    if (wanted === length) return;
    tA.multiplyScalar(stiffness * (length - wanted) / (length * (LIGHT[a] + LIGHT[b])));
    p[a].addScaledVector(tA, LIGHT[a]);
    p[b].addScaledVector(tA, -LIGHT[b]);
  }

  // Keeps a knee or elbow on its own side of the limb: `way` is where the joint may point.
  function hinge(root, joint, end, way, least, strength) {
    tA.addVectors(p[root], p[end]).multiplyScalar(0.5);
    const short = least - tB.subVectors(p[joint], tA).dot(way);
    if (short <= 0) return;
    p[joint].addScaledVector(way, short * strength * 0.5);
    p[root].addScaledVector(way, -short * strength * 0.15);
    p[end].addScaledVector(way, -short * strength * 0.35);
  }

  function touchGround() {
    for (let i = 0; i < count; i += 1) {
      const depth = ground[i] + RADIUS[i] - p[i].y;
      if (depth <= 0) continue;
      p[i].y += depth;
      // Friction against the slope, in proportion to how hard the point presses.
      tA.subVectors(p[i], before[i]);
      tA.addScaledVector(slope, -tA.dot(slope));
      const slip = tA.length();
      if (slip > 0) p[i].addScaledVector(tA, -Math.min(1, GRIP * depth / slip));
    }
  }

  function step() {
    age += STEP;
    if (puffed) rest += STEP;
    if (how.swallow) {
      // Carry the sand and everything on it together, without flinging the body
      // across the other side once it reaches the opening.
      const advance = Math.min(STEP, Math.max(0, slide - age + STEP)) * CONFIG.wormPullBreachStrength * 0.8;
      for (let i = 0; i < count; i++) {
        p[i].addScaledVector(push, advance);
        before[i].addScaledVector(push, advance);
        ground[i] = age < slide ? lipY - 9 * age * age : -Infinity;
      }
    }
    const drag = rest < 1 ? 0.996 : Math.max(0.6, 0.98 - (rest - 1) * 0.15); // the sand packs around a body that has lain a while
    const fall = CONFIG.playerGravity * STEP * STEP;
    for (let i = 0; i < count; i += 1) {
      tA.subVectors(p[i], before[i]).multiplyScalar(drag);
      before[i].copy(p[i]);
      p[i].add(tA);
      p[i].y -= fall;
    }
    if (how.wind && age < WIND_SECONDS) {
      const gust = how.wind * (1 - age / WIND_SECONDS) * (0.7 + 0.5 * Math.sin(age * 11)) * STEP * STEP;
      for (let i = 0; i < count; i += 1) p[i].addScaledVector(push, gust);
    }
    if (age < how.shake) {
      for (const i of LIMBS) before[i].add(tA.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.05));
    }
    chestFrame();
    const tone = 0.16 * (1 - smoothstep(age, how.tone * 0.25, how.tone)) + 0.0015;
    LIMBS.forEach((index, i) => {
      const held = posture[i];
      tD.copy(shoulderMid).addScaledVector(tX, held.x).addScaledVector(tY, held.y).addScaledVector(tZ, held.z).sub(p[index]);
      const pull = index >= KL ? tone * 0.25 : tone;
      p[index].addScaledVector(tD, pull);
      before[index].addScaledVector(tD, pull * 0.75); // mostly moved, not flung
    });
    const ease = Math.min(1, age / 0.25);
    const brace = 1 - 0.55 * smoothstep(age, 0, how.hold);
    for (let pass = 0; pass < PASSES; pass += 1) {
      for (let i = 0; i < links.length; i += 1) {
        const [a, b, least, most] = links[i];
        const start = startLength[i];
        link(a, b, start < least ? start + (least - start) * ease : least, start > most ? start + (most - start) * ease : most);
      }
      // Legs hold the hips up until they buckle.
      if (age < how.hold) {
        if (p[AL].y - RADIUS[AL] < ground[AL] + 0.15) link(HL, AL, legLength[0] * brace, 9, 0.7);
        if (p[AR].y - RADIUS[AR] < ground[AR] + 0.15) link(HR, AR, legLength[1] * brace, 9, 0.7);
      }
      if (pass % 2 === 0) {
        chestFrame();
        pelvisFrame();
        hinge(HL, KL, AL, pelvisZ, 0.05, 0.8);
        hinge(HR, KR, AR, pelvisZ, 0.05, 0.8);
        tD.copy(tZ).negate();
        hinge(SL, EL, WL, tD, 0.04, 0.3);
        hinge(SR, ER, WR, tD, 0.04, 0.3);
        // A thigh swings only a little way behind the hips.
        for (const [hip, knee] of [[HL, KL], [HR, KR]]) {
          const back = -0.45 - tA.subVectors(p[knee], p[hip]).dot(pelvisZ);
          if (back <= 0) continue;
          p[knee].addScaledVector(pelvisZ, back * 0.5);
          p[hip].addScaledVector(pelvisZ, -back * 0.2);
        }
      }
      touchGround();
    }
  }

  // Ground under each point, and rock faces crossed since the last frame.
  function feelGround() {
    if (how.swallow) return; // the moving surface is handled in step()
    for (let i = 0; i < count; i += 1) {
      tA.subVectors(p[i], last[i]);
      const length = tA.length();
      if (length > 0.02) {
        const hit = raycastWorldCollision(last[i], tA.divideScalar(length), length + RADIUS[i] * 0.5);
        if (hit) {
          getWorldCollisionHitNormal(hit, tB);
          if (tB.dot(tA) > 0) tB.negate();
          p[i].copy(hit.point).addScaledVector(tB, RADIUS[i] * 0.6);
          before[i].copy(p[i]);
        }
      }
      last[i].copy(p[i]);
      ground[i] = samplePlayerGroundHeight(p[i].x, p[i].z, p[i].y - RADIUS[i]);
    }
    const { x, y, z } = p[HL], d = 0.7;
    const height = (dx, dz) => samplePlayerGroundHeight(x + dx, z + dz, y - RADIUS[HL]);
    slope.set(clamp(height(-d, 0) - height(d, 0), -2, 2), 2 * d, clamp(height(0, -d) - height(0, d), -2, 2)).normalize();
  }

  function puff() {
    puffed = true;
    const { x, z } = hipMid;
    if (getSurfaceType(x, z) !== "sand") return;
    for (let i = 0; i < 16; i += 1) {
      const angle = Math.random() * Math.PI * 2, out = 3 + Math.random() * 5;
      const from = [SL, SR, HL, HR][i % 4];
      dustFX.emit(p[from].x + Math.cos(angle) * 0.6, ground[from] + 0.15, p[from].z + Math.sin(angle) * 0.6,
        Math.cos(angle) * out, 1.2 + Math.random() * 2.2, Math.sin(angle) * out,
        { size: 0.9 + Math.random(), grow: 3.5 + Math.random() * 2.5, life: 0.8 + Math.random() * 0.7, alpha: 0.3, drag: 2.6, gravity: 2 });
    }
  }

  function vanish() {
    gone = asleep = true;
    figure.visible = false;
  }

  function update(delta) {
    if (gone) return;
    if (!asleep) {
      feelGround();
      lag = Math.min(lag + delta, 0.05);
      while (lag >= STEP) { step(); lag -= STEP; }
      chestFrame();
      if (!puffed && Math.min(p[HL].y - ground[HL], p[SL].y - ground[SL], p[SR].y - ground[SR]) < 0.5) puff();
      // Asleep once nothing has gone anywhere for a while. Points can tremble in place.
      watched += delta;
      if (watched > 0.4) {
        asleep = age > 12 || rest > 4 || p.every((point, i) => i >= count || point.distanceTo(mark[i]) < STILL * Math.max(1, rest));
        p.forEach((point, i) => mark[i].copy(point));
        watched = 0;
      }
      // The camera and name follow the body.
      const floor = how.swallow ? -Infinity : samplePlayerGroundHeight(hipMid.x, hipMid.z, hipMid.y - 0.3);
      figure.position.set(hipMid.x, Math.max(floor, hipMid.y - STAND), hipMid.z);
      figure.rotation.set(0, figure.rotation.y, 0);
    }
    solveFigure(figure);
    if (age > how.burn) { burnAway(figure, scene); vanish(); }
    else if (how.swallow && figure.position.y < lipY - 6) vanish();
  }

  // Axis square to a limb, from its bend when it has one and `side` when it is straight.
  function limbHinge(root, joint, end, side, spare, sign, axis, pole) {
    tA.subVectors(end, root).normalize();
    pole.addVectors(root, end).multiplyScalar(-0.5).add(joint);
    pole.addScaledVector(tA, -tA.dot(pole));
    axis.crossVectors(tA, pole).multiplyScalar(sign);
    axis.addScaledVector(side, 0.08).addScaledVector(tA, -tA.dot(axis));
    if (axis.lengthSq() < 0.0004) axis.copy(spare).addScaledVector(tA, -tA.dot(spare));
    axis.normalize();
    pole.crossVectors(axis, tA).multiplyScalar(sign);
  }

  // Writes the points into the figure's parts. Called from solveFigure.
  function pose() {
    figure.updateMatrixWorld();
    tInverse.copy(figure.matrixWorld).invert();
    tQuat.setFromRotationMatrix(tInverse);
    chestFrame();
    pelvisFrame();
    for (const axis of [tX, tY, tZ, pelvisX, pelvisY, pelvisZ]) axis.applyQuaternion(tQuat);
    shoulderMid.applyMatrix4(tInverse);
    hipMid.applyMatrix4(tInverse);

    pelvis.position.copy(hipMid);
    pelvis.quaternion.setFromRotationMatrix(tMatrix.makeBasis(pelvisX, pelvisY, pelvisZ));
    chest.quaternion.setFromRotationMatrix(tMatrix.makeBasis(tX, tY, tZ));
    chest.position.copy(shoulderMid).addScaledVector(tY, -1.4).addScaledVector(tZ, -0.01);
    // Keep the waist joined when the spine is bent.
    tA.copy(hipMid).addScaledVector(pelvisY, WAIST_Y - HIP_Y);
    chest.position.lerp(tA, 0.35);

    head.position.copy(NECK).applyQuaternion(chest.quaternion).add(chest.position);
    tB.copy(p[HEAD]).applyMatrix4(tInverse).sub(head.position).normalize();
    tC.copy(tZ).addScaledVector(tB, -tB.dot(tZ)).normalize();
    head.quaternion.setFromRotationMatrix(tMatrix.makeBasis(tA.crossVectors(tB, tC), tB, tC));

    armRig.position.set(0, -SOLE, 0);
    armRig.rotation.set(0, 0, 0);
    const local = (index, rig, out) => out.copy(p[index]).applyMatrix4(tInverse).sub(rig.position);
    for (const [leg, hip, knee, ankle] of [[left, HL, KL, AL], [right, HR, KR, AR]]) {
      local(hip, legRig, leg.hip);
      local(knee, legRig, leg.knee);
      local(ankle, legRig, leg.ankle);
      limbHinge(leg.hip, leg.knee, leg.ankle, pelvisX, pelvisY, -1, tC, tD);
      drawLeg(leg, tC);
      // Toes ahead of the shin, pointed a little.
      tB.subVectors(leg.knee, leg.ankle).normalize();
      tA.crossVectors(tC, tB).addScaledVector(tB, -0.45).normalize();
      tB.crossVectors(tA, tC);
      leg.foot.quaternion.setFromRotationMatrix(tMatrix.makeBasis(tC, tB, tA));
    }
    for (const [arm, shoulder, elbow, wrist] of [[arms.left, SL, EL, WL], [arms.right, SR, ER, WR]]) {
      local(shoulder, armRig, arm.shoulder);
      local(elbow, armRig, arm.elbow);
      local(wrist, armRig, arm.wrist);
      limbHinge(arm.shoulder, arm.elbow, arm.wrist, tX, tY, 1, hingeAxis, polePoint);
      drawArm(arm, hingeAxis, polePoint);
      tB.subVectors(arm.wrist, arm.elbow).normalize();
      tA.copy(polePoint).addScaledVector(tB, -tB.dot(polePoint)).normalize();
      tC.crossVectors(tA, tB);
      arm.hand.quaternion.setFromRotationMatrix(tMatrix.makeBasis(tA, tB, tC));
      arm.hand.position.copy(arm.wrist).addScaledVector(tB, 0.18);
      relaxHand(arm, 1);
    }

    for (const w of Object.values(weapons)) w.visible = w === weapon;
    if (weapon) {
      // Along its two ends, rolling onto its flat side.
      tB.subVectors(p[GB], p[GA]).normalize();
      tA.set(1, 0, 0).applyQuaternion(weaponTurn);
      tC.crossVectors(tB, UP);
      if (tC.lengthSq() > 0.05) tA.lerp(tC.normalize().multiplyScalar(tC.dot(tA) < 0 ? -1 : 1), 0.12);
      tA.addScaledVector(tB, -tB.dot(tA)).normalize();
      weaponTurn.setFromRotationMatrix(tMatrix.makeBasis(tA, tB, tC.crossVectors(tA, tB)));
      weapon.quaternion.copy(tQuat).multiply(weaponTurn);
      weapon.position.copy(p[GA]).addScaledVector(tB, -weaponBase).applyMatrix4(tInverse).sub(armRig.position);
    }
  }

  function restore() {
    if (gone) figure.visible = true;
    moved.forEach((part, i) => {
      part.position.copy(saved[i].position);
      part.rotation.copy(saved[i].rotation);
    });
    if (wing) {
      figure.add(wing);
      wing.position.copy(worn.position);
      wing.quaternion.copy(worn.quaternion);
    }
    for (const [name, w] of Object.entries(weapons)) w.visible = drawn[name];
    figure.rotation.set(0, figure.rotation.y, 0);
  }

  return { update, pose, restore, points: p, get gone() { return gone; }, get asleep() { return asleep; } };
}
const hingeAxis = vec(), polePoint = vec();
