// Jointed arms and hands. Rendering only. A weapon is placed first, then each arm bends at the
// elbow to put its hand on the grip, so hands stay on weapons at any aim angle. The player and
// remote players use the same poses; weapon-pose.js decides what each figure is doing.
//
// Positions are in the figure's own space: it faces +Z and its right hand is on the -X side.
import * as THREE from "three";

const UPPER = 1.08;   // shoulder to elbow
const LOWER = 1.12;   // elbow to the middle of the fist
const MAX_REACH = UPPER + LOWER - 0.02;
const SHOULDER = { left: new THREE.Vector3(0.88, 3.24, 0.14), right: new THREE.Vector3(-0.88, 3.24, 0.14) };
const ELBOW = { left: new THREE.Vector3(0.75, -1, -0.35), right: new THREE.Vector3(-0.3, -1, -0.3) };
const AIM_YAW_LIMIT = THREE.MathUtils.degToRad(60);
const AIM_PITCH_LIMIT = THREE.MathUtils.degToRad(75);

// Where hands go on each weapon, in the weapon model's space: +Y along the barrel or blade,
// +X up. Built models are scaled, so these are too.
const GRIPS = {
  knife: { right: new THREE.Vector3(0, 0, 0) },
  maula: { right: new THREE.Vector3(-0.38, 0.5, 0), chamber: new THREE.Vector3(0.1, 1.2, 0) },
  lasgun: { right: new THREE.Vector3(-0.34, 0.66, 0), under: -0.24, foreMin: 0.8, foreMax: 1.35 },
};

const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;
const vec = (x, y, z) => new THREE.Vector3(x, y, z);

// Knife chop: up outside the shoulder, down through the front, back. It stays on the right,
// where the camera behind the player can see it.
const SLASH = [
  { t: 0, hand: vec(-1.42, 2.15, 0.85), blade: vec(-0.3, 0.6, 0.75) },
  { t: 0.1, hand: vec(-1.7, 4.45, 0.35), blade: vec(-0.35, 0.95, -0.25) },
  { t: 0.27, hand: vec(-1.8, 3.05, 1.7), blade: vec(-0.05, 0.45, 1) },
  { t: 0.46, hand: vec(-1.6, 1.8, 1.35), blade: vec(-0.1, -0.35, 0.9) },
  { t: 1, hand: vec(-1.42, 2.15, 0.85), blade: vec(-0.3, 0.6, 0.75) },
];

const ORIGIN = vec(0, 0, 0), UP = vec(0, 1, 0), DOWN = vec(0, -1, 0), SIDE = vec(1, 0, 0), AHEAD = vec(0, 0, 1);
const tA = vec(0, 0, 0), tB = vec(0, 0, 0), tC = vec(0, 0, 0), tReach = vec(0, 0, 0), tPole = vec(0, 0, 0);
const tElbow = vec(0, 0, 0), tDir = vec(0, 0, 0), tUp = vec(0, 0, 0), tGrip = vec(0, 0, 0), tRod = vec(0, 0, 0);
const rightHand = vec(0, 0, 0), leftHand = vec(0, 0, 0), rightRod = vec(0, 0, 0), leftRod = vec(0, 0, 0);
const tMatrix = new THREE.Matrix4();

function buildFist(material, makeMesh) {
  // Local X runs through the fist along whatever it holds; +Y points away from the wrist.
  const hand = new THREE.Group();
  const palm = makeMesh(new THREE.SphereGeometry(0.16, 10, 8), material);
  palm.scale.set(1, 1, 0.92);
  palm.position.y = -0.04;
  hand.add(palm);
  for (let i = 0; i < 4; i += 1) {
    const finger = makeMesh(new THREE.CapsuleGeometry(0.042, 0.15, 3, 6), material);
    finger.rotation.x = Math.PI / 2;
    finger.position.set(-0.12 + (i * 0.08), 0.1, 0);
    hand.add(finger);
  }
  const thumb = makeMesh(new THREE.CapsuleGeometry(0.045, 0.13, 3, 6), material);
  thumb.rotation.z = Math.PI / 2;
  thumb.position.set(0.04, 0.05, 0.14);
  hand.add(thumb);
  return hand;
}

export function createArms({ makeMesh, sleeve, forearm, cuff, glove, weapons }) {
  const rig = new THREE.Group();
  const arms = {};
  for (const side of ["left", "right"]) {
    const upper = new THREE.Group();
    upper.position.copy(SHOULDER[side]);
    const sleeveMesh = makeMesh(new THREE.CylinderGeometry(0.21, 0.17, UPPER, 9), sleeve);
    sleeveMesh.position.y = -UPPER / 2;
    const elbow = makeMesh(new THREE.SphereGeometry(0.175, 9, 7), sleeve);
    elbow.position.y = -UPPER;
    const joint = makeMesh(new THREE.SphereGeometry(0.21, 9, 7), sleeve);
    upper.add(joint, sleeveMesh, elbow);

    const lower = new THREE.Group();
    const length = LOWER - 0.12;
    const forearmMesh = makeMesh(new THREE.CylinderGeometry(0.155, 0.115, length, 9), forearm);
    forearmMesh.position.y = -length / 2;
    const cuffMesh = makeMesh(new THREE.CylinderGeometry(0.15, 0.14, 0.2, 9), cuff);
    cuffMesh.position.y = -length + 0.12;
    lower.add(forearmMesh, cuffMesh);

    const hand = buildFist(glove, makeMesh);
    rig.add(upper, lower, hand);
    arms[side] = { upper, lower, hand };
  }
  for (const weapon of Object.values(weapons)) rig.add(weapon);
  return {
    rig, arms, weapons,
    weapon: "knife", aim: vec(0, 0, 0), hasAim: false,
    raise: 0, stow: 0, swing: 1, recoil: 0, reload: 0,
  };
}

// Bends one arm so the fist is at `target`, closed around the direction `rod`.
function reach(arm, side, target, rod) {
  const shoulder = SHOULDER[side];
  tReach.subVectors(target, shoulder);
  const distance = clamp(tReach.length(), 0.35, MAX_REACH);
  tReach.normalize();
  const along = ((UPPER * UPPER) - (LOWER * LOWER) + (distance * distance)) / (2 * distance);
  const out = Math.sqrt(Math.max(0, (UPPER * UPPER) - (along * along)));
  tPole.copy(ELBOW[side]).addScaledVector(tReach, -ELBOW[side].dot(tReach));
  if (tPole.lengthSq() < 0.0001) tPole.set(0, 0, -1);
  tPole.normalize();
  tElbow.copy(shoulder).addScaledVector(tReach, along).addScaledVector(tPole, out);

  tA.subVectors(tElbow, shoulder).normalize();
  arm.upper.quaternion.setFromUnitVectors(DOWN, tA);
  arm.hand.position.copy(shoulder).addScaledVector(tReach, distance);
  tB.subVectors(arm.hand.position, tElbow).normalize();
  arm.lower.position.copy(tElbow);
  arm.lower.quaternion.setFromUnitVectors(DOWN, tB);

  // Fist: X along the thing held, Y continuing the forearm as nearly as that allows.
  tA.copy(rod).normalize();
  tB.addScaledVector(tA, -tA.dot(tB));
  if (tB.lengthSq() < 0.0001) tB.copy(Math.abs(tA.y) < 0.9 ? UP : AHEAD).addScaledVector(tA, -tA.dot(UP));
  tB.normalize();
  arm.hand.quaternion.setFromRotationMatrix(tMatrix.makeBasis(tA, tB, tC.crossVectors(tA, tB)));
}

// Turns a weapon so its barrel or blade follows `direction`, then puts its grip at `hand`.
function place(weapon, grip, hand, direction) {
  tDir.copy(direction).normalize();
  tUp.copy(UP).addScaledVector(tDir, -tDir.y);
  if (tUp.lengthSq() < 0.0001) tUp.set(0, 0, -1);
  tUp.normalize();
  weapon.quaternion.setFromRotationMatrix(tMatrix.makeBasis(tUp, tDir, tC.crossVectors(tUp, tDir)));
  weapon.position.copy(hand).sub(onWeapon(weapon, grip, tC, true));
}

function onWeapon(weapon, point, out, offsetOnly = false) {
  out.copy(point).multiply(weapon.scale).applyQuaternion(weapon.quaternion);
  return offsetOnly ? out : out.add(weapon.position);
}

// Direction from `origin` to the aim point, limited to what the arms can do. When the figure
// has its back to the aim (running away from it) the weapon points ahead, slightly lowered.
function aimFrom(state, origin, out) {
  if (!state.hasAim) return out.set(0, -0.15, 1).normalize();
  tA.copy(state.aim);
  state.rig.worldToLocal(tA).sub(origin);
  const yaw = Math.atan2(tA.x, tA.z);
  const pitch = Math.atan2(tA.y, Math.hypot(tA.x, tA.z));
  const facing = 1 - smoothstep(Math.abs(yaw), Math.PI * 0.36, Math.PI * 0.6);
  const y = clamp(yaw, -AIM_YAW_LIMIT, AIM_YAW_LIMIT) * facing;
  const p = lerp(-0.15, clamp(pitch, -AIM_PITCH_LIMIT, AIM_PITCH_LIMIT), facing);
  return out.set(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p));
}

// A gun aimed dead ahead is hidden from the camera behind the player, so between shots the
// muzzle is carried a little up and out. `raise` brings it onto the aim point.
function carry(state, direction) {
  direction.y += 0.5 * (1 - state.raise);
  direction.x -= 0.22 * (1 - state.raise);
  direction.normalize();
}

function poseKnife(state) {
  const t = clamp(state.swing, 0, 1);
  let i = 1;
  while (i < SLASH.length - 1 && t > SLASH[i].t) i += 1;
  const from = SLASH[i - 1], to = SLASH[i];
  const blend = smoothstep(t, from.t, to.t);
  rightHand.lerpVectors(from.hand, to.hand, blend);
  tRod.lerpVectors(from.blade, to.blade, blend).normalize();
  place(state.weapons.knife, GRIPS.knife.right, rightHand, tRod);
  rightRod.copy(tRod);
}

function poseMaula(state) {
  // Half-raised with a bent elbow; the arm straightens to shoot.
  tGrip.set(lerp(-1.35, -1.1, state.raise), lerp(2.45, 3.05, state.raise), lerp(0.55, 0.25, state.raise));
  aimFrom(state, tGrip, tRod);
  carry(state, tRod);
  rightHand.copy(tGrip).addScaledVector(tRod, lerp(0.5, 1.45, state.raise) - (state.recoil * 0.35));
  tRod.y += state.recoil * 0.55;

  // Reload: bring the pistol to the chest, muzzle up, and work the chamber with the left hand.
  const away = smoothstep(state.reload, 0, 0.18) * (1 - smoothstep(state.reload, 0.82, 1));
  if (away > 0) {
    rightHand.lerp(tA.set(-0.5, 2.35, 1.0), away);
    tRod.normalize().lerp(tB.set(0.35, 0.75, 0.6), away);
  }
  const weapon = state.weapons.maula;
  place(weapon, GRIPS.maula.right, rightHand, tRod);
  rightRod.copy(SIDE).applyQuaternion(weapon.quaternion);
  if (away > 0) {
    onWeapon(weapon, GRIPS.maula.chamber, tA);
    tA.y -= Math.max(0, Math.sin(state.reload * Math.PI * 5)) * 0.35;
    leftHand.lerp(tA, away);
    leftRod.lerp(tB.copy(UP).applyQuaternion(weapon.quaternion), away);
  }
}

function poseLasgun(state) {
  // Butt by the right shoulder, both hands on. Far enough out to be seen past the body.
  const weapon = state.weapons.lasgun;
  tGrip.set(-0.8, lerp(2.62, 2.85, state.raise), 0.42);
  aimFrom(state, tGrip, tRod);
  carry(state, tRod);
  place(weapon, ORIGIN, tGrip, tRod);
  onWeapon(weapon, GRIPS.lasgun.right, rightHand);
  rightRod.copy(SIDE).applyQuaternion(weapon.quaternion);
  // The left hand holds as far forward as it can reach.
  for (let y = GRIPS.lasgun.foreMax; ; y -= 0.05) {
    onWeapon(weapon, tB.set(GRIPS.lasgun.under, y, 0), tA);
    if (y <= GRIPS.lasgun.foreMin || tA.distanceTo(SHOULDER.left) < MAX_REACH - 0.03) break;
  }
  leftHand.copy(tA);
  leftRod.copy(UP).applyQuaternion(weapon.quaternion);
}

const POSES = { knife: poseKnife, maula: poseMaula, lasgun: poseLasgun };

// Places both arms and the weapon from the figure's current state. Has no memory of its own, so
// it can be called again within a frame (to read the muzzle) and gives the same answer.
export function solveArms(figure) {
  const data = figure.userData;
  const state = data.armState;
  if (!state) return;
  const swing = Math.sin(data.stride ?? 0) * 0.7 * (data.strideAmount ?? 0);
  const hang = (side, out) => out.set(side * 1.16, 1.28 + (Math.abs(swing) * 0.18), 0.32 - (side * swing));

  hang(1, leftHand);
  leftRod.copy(AHEAD);
  POSES[state.weapon](state);
  if (state.stow > 0) {
    rightHand.lerp(hang(-1, tA), state.stow);
    rightRod.lerp(AHEAD, state.stow);
    if (state.weapon !== "knife") {
      leftHand.lerp(hang(1, tA), state.stow);
      leftRod.lerp(AHEAD, state.stow);
    }
  }
  const ride = data.ridePose ?? 0;
  if (ride > 0) {
    leftHand.lerp(tA.set(0.55, 2.7, 1.75), ride);
    leftRod.lerp(SIDE, ride);
  }
  const climb = data.climbAmount ?? 0;
  if (climb > 0) {
    const step = Math.sin(data.climbPhase ?? 0) * 0.42;
    leftHand.lerp(tA.set(0.72, 4.72 + step, 0.85), climb);
    rightHand.lerp(tA.set(-0.72, 4.72 - step, 0.85), climb);
    leftRod.lerp(SIDE, climb);
    rightRod.lerp(SIDE, climb);
  }
  reach(state.arms.left, "left", leftHand, leftRod);
  reach(state.arms.right, "right", rightHand, rightRod);
}

// Advances the smoothed parts of the pose. Call once per frame, then solveArms.
export function advanceArms(figure, { weapon, holstered, raised, swing, recoil, reload, aim }, delta) {
  const state = figure.userData.armState;
  if (!state) return;
  state.weapon = weapon in POSES ? weapon : "knife";
  state.stow = damp(state.stow, holstered ? 1 : 0, 14, delta);
  if (state.stow < 0.005) state.stow = 0;
  state.raise = raised ? 1 : damp(state.raise, 0, 6, delta); // up at once to shoot, eases down
  state.swing = swing;
  state.recoil = recoil;
  state.reload = reload;
  state.hasAim = Boolean(aim);
  if (aim) state.aim.copy(aim);
}
