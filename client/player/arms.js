// Jointed arms and hands. Rendering only. A weapon is placed first, then each arm bends at the
// elbow to put its hand on the grip, so hands stay on weapons at any aim angle. The player and
// remote players use the same poses; weapon-pose.js decides what each figure is doing.
//
// Positions are in the figure's own space: it faces +Z and its right hand is on the -X side.
import { poseRoll } from "./roll.js";
import * as THREE from "three";
import { knifeTurn, poseBlade, updateKnifeTrail } from "../weapons/knife-motion.js";
import { cycleLauncher } from "../weapons/launcher-model.js";
import { poseHead } from "./head.js";
import { solveLegs } from "./legs.js";
import { createLimbSkin, sweepLimb } from "./limb-skin.js";

const UPPER = 0.9;    // shoulder to elbow
const LOWER = 0.84;   // elbow to wrist
const WRIST = 0.18;   // wrist to the middle of the fist
const GRIP_REACH = UPPER + LOWER + WRIST - 0.16; // room for the wrist to turn across a grip
// Relative to the chest pivot. Recompute sockets after the torso turns or leans.
const SHOULDER = { left: new THREE.Vector3(0.68, 1.4, 0.01), right: new THREE.Vector3(-0.68, 1.4, 0.01) };
const AIM_YAW_LIMIT = THREE.MathUtils.degToRad(60);
const AIM_PITCH_LIMIT = THREE.MathUtils.degToRad(75);

// Where hands go on each weapon, in the weapon model's space: +Y along the barrel or blade,
// +X up. The guns are in weapon-models.js.
const GRIPS = {
  knife: { right: new THREE.Vector3(0, 0, 0) },
  maula: { right: new THREE.Vector3(-0.11, -0.02, 0), chamber: new THREE.Vector3(0.36, 0.2, 0) },
  launcher: { right: new THREE.Vector3(-.40, .68, 0), under: -.32, foreMin: 1.18, foreMax: 1.67 },
  lasgun: { right: new THREE.Vector3(-0.23, 0.68, 0), under: -0.1, foreMin: 1.4, foreMax: 1.78 },
};

const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;
const vec = (x, y, z) => new THREE.Vector3(x, y, z);

const ORIGIN = vec(0, 0, 0), UP = vec(0, 1, 0), DOWN = vec(0, -1, 0), SIDE = vec(1, 0, 0), AHEAD = vec(0, 0, 1);
const tA = vec(0, 0, 0), tB = vec(0, 0, 0), tC = vec(0, 0, 0), tReach = vec(0, 0, 0), tPole = vec(0, 0, 0);
const tElbow = vec(0, 0, 0), tDir = vec(0, 0, 0), tUp = vec(0, 0, 0), tGrip = vec(0, 0, 0), tRod = vec(0, 0, 0);
const rightPole = vec(0, 0, 0), leftPole = vec(0, 0, 0);
const HANG_POLE = { left: vec(0.32, 0, -1), right: vec(-0.32, 0, -1) };   // elbows back when arms hang
const HOLD_POLE = { left: vec(0.45, -1, -0.1), right: vec(-0.55, -1, -0.25) }; // and down when holding
const rightHand = vec(0, 0, 0), leftHand = vec(0, 0, 0), rightRod = vec(0, 0, 0), leftRod = vec(0, 0, 0);
const tMatrix = new THREE.Matrix4();

// Rings of the arm skin (limb-skin.js): 0 shoulder, 0.5 elbow, 1 wrist.
const RINGS = [
  [-0.135, 0.001, "sleeve"], [-0.11, 0.13], [-0.065, 0.198], [0.005, 0.237], [0.075, 0.24],
  [0.15, 0.211], [0.2, 0.19], [0.27, 0.201], [0.32, 0.197], [0.41, 0.158], [0.45, 0.163],
  [0.49, 0.151], [0.53, 0.158], [0.57, 0.17], [0.59, 0.166],
  [0.58, 0.172, "forearm"], [0.605, 0.186], [0.67, 0.184], [0.76, 0.16], [0.84, 0.129],
  [0.83, 0.14, "glove"], [0.85, 0.145], [0.88, 0.133], [0.93, 0.115], [1, 0.102], [1.05, 0.096],
];

// Local X follows the grip. Each gloved finger bends in the YZ plane
// from the same knuckle, curling around the grip or relaxing at the side.
function buildHand(material, makeMesh, side) {
  const hand = new THREE.Group();
  const palm = makeMesh(new THREE.SphereGeometry(1, 14, 10), material);
  palm.scale.set(0.139, 0.145, 0.089);
  palm.position.set(0, -0.071, 0.032 * side);
  hand.add(palm);

  const fingers = [];
  for (let i = 0; i < 4; i += 1) {
    const length = [0.165, 0.212, 0.24, 0.218][i];
    const tube = (points) => new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(points.map(([y, z]) => vec(0, y, z * side))), 9, 0.034, 7
    );
    const grip = tube([[-0.035, 0.079], [0.064, 0.084], [0.102, 0.02], [0.088, -0.059], [0.005, -0.084]]);
    const loose = tube([[-0.035, 0.079], [0.048, 0.067], [length * 0.7, 0.048], [length * 0.94, 0.006], [length, -0.042]]);
    grip.morphAttributes.position = [loose.attributes.position];
    grip.morphAttributes.normal = [loose.attributes.normal];
    const finger = makeMesh(grip, material);
    finger.position.x = (i - 1.5) * 0.064;
    hand.add(finger);
    fingers.push(finger);
  }
  const thumb = makeMesh(new THREE.CapsuleGeometry(0.042, 0.128, 4, 8), material);
  thumb.position.set(0.108, -0.02, -0.082 * side);
  thumb.rotation.x = -0.37 * side;
  hand.add(thumb);
  return { hand, fingers, thumb };
}

export function relaxHand(arm, amount) {
  for (const finger of arm.fingers) finger.morphTargetInfluences[0] = amount;
  arm.thumb.rotation.z = lerp(0.9, -0.37, amount);
}

export function createArms({ makeMesh, sleeve, forearm, plate, glove, weapons, chest }) {
  const rig = new THREE.Group();
  const arms = {};
  const plateMaterial = plate.clone();
  plateMaterial.side = THREE.DoubleSide;
  plateMaterial.flatShading = false;
  for (const side of ["left", "right"]) {
    const skin = createLimbSkin(RINGS, { sleeve, forearm, glove }, makeMesh);
    const bracer = makeMesh(new THREE.CylinderGeometry(0.191, 0.16, 0.29, 14, 1, true, -Math.PI * 0.42, Math.PI * 0.84), plateMaterial);
    const { hand, fingers, thumb } = buildHand(glove, makeMesh, side === "left" ? 1 : -1);
    rig.add(skin.group, bracer, hand);
    arms[side] = { skin, bracer, hand, fingers, thumb, shoulder: vec(0, 0, 0), elbow: vec(0, 0, 0), wrist: vec(0, 0, 0) };
  }
  for (const weapon of Object.values(weapons)) rig.add(weapon);
  return {
    rig, arms, weapons, chest,
    weapon: "knife", aim: vec(0, 0, 0), hasAim: false, aimYaw: 0,
    shotWeapon: null, shotAge: 0, draw: 0,
    raise: 0, stow: 0, swing: 1, swingId: 0, recoil: 0, reload: 0, twist: 0,
  };
}

// Two-bone bend from `shoulder` to `wrist`; leaves the elbow in tElbow and moves `wrist` into reach.
function bend(shoulder, wrist, pole) {
  tReach.subVectors(wrist, shoulder);
  const distance = clamp(tReach.length(), 0.4, UPPER + LOWER - 0.02);
  tReach.normalize();
  wrist.copy(shoulder).addScaledVector(tReach, distance);
  const along = ((UPPER * UPPER) - (LOWER * LOWER) + (distance * distance)) / (2 * distance);
  const out = Math.sqrt(Math.max(0, (UPPER * UPPER) - (along * along)));
  tPole.copy(pole).addScaledVector(tReach, -pole.dot(tReach));
  if (tPole.lengthSq() < 0.0001) tPole.set(0, 0, -1);
  tPole.normalize();
  tElbow.copy(shoulder).addScaledVector(tReach, along).addScaledVector(tPole, out);
}

const tWrist = vec(0, 0, 0), tAxis = vec(0, 0, 0);

const bladeTurn = new THREE.Quaternion();
const tPalm = new THREE.Quaternion();

// Plant the leading hand, then push off with the other as the feet come through.
// Hand targets live in the arm rig. A planted palm stays in ground space.
function rollHands(data) {
  const { rollPhase: t, rollTuck: fold, rollPivot: pivot, armState } = data;
  const forward = smoothstep(t, .49, .73);
  leftHand.lerp(tA.set(.64, 2.61 - .25 * forward, .87 + .49 * forward), fold);
  rightHand.lerp(tA.set(-.18 - .64 * forward, 2.62 - .76 * forward, .64), fold);
  rightPole.lerp(tA.set(-.7, -.54, -.15), fold);
  const support = smoothstep(t, .04, .19) * (1 - smoothstep(t, .32, .46));
  const push = smoothstep(t, .5, .61) * (1 - smoothstep(t, .71, .87));
  if (support || push) {
    if (support) tA.set(.67, .16, 1.24 - 12 * (t - .23));
    else tA.set(-1.04, .18, -.54 - 8 * (t - .64));
    tA.sub(pivot.position).applyQuaternion(tPalm.copy(pivot.quaternion).invert()).sub(armState.rig.position);
    const hand = support ? leftHand : rightHand;
    hand.lerp(tA, support || push);
    const rod = support ? leftRod : rightRod;
    rod.lerp(SIDE, support || push);
  }
}

// Bends one arm so the fist is at `target`, closed around the direction `rod`.
function reach(arm, target, rod, pole, blade = false) {
  const tShoulder = arm.shoulder;
  tA.copy(rod).normalize();
  // During a thrust or recovery the blade and forearm can line up. At
  // that point projecting the forearm onto the grip plane flips the fist.
  // Turn a neutral palm with the blade instead. All strokes face forward.
  if (blade) bladeTurn.setFromUnitVectors(AHEAD, tA);
  // Twice: the first pass finds which way the forearm comes in, which sets where the wrist is.
  tWrist.copy(target);
  for (let pass = 0; pass < 2; pass += 1) {
    bend(tShoulder, tWrist, pole);
    tB.subVectors(tWrist, tElbow).normalize();
    if (blade) tC.copy(DOWN).applyQuaternion(bladeTurn);
    else tC.copy(tB).addScaledVector(tA, -tA.dot(tB));
    if (tC.lengthSq() < 0.02) tC.copy(Math.abs(tA.y) < 0.9 ? UP : AHEAD).addScaledVector(tA, -tA.dot(Math.abs(tA.y) < 0.9 ? UP : AHEAD));
    tC.normalize().lerp(tB, 0.35).normalize(); // a wrist only bends so far
    tWrist.copy(target).addScaledVector(tC, -WRIST);
  }
  bend(tShoulder, tWrist, pole);
  arm.hand.position.copy(tWrist).addScaledVector(tC, WRIST);
  tB.copy(tC).addScaledVector(tA, -tA.dot(tC)).normalize();
  arm.hand.quaternion.setFromRotationMatrix(tMatrix.makeBasis(tA, tB, tC.crossVectors(tA, tB)));

  tAxis.crossVectors(tReach, tPole).normalize();
  arm.elbow.copy(tElbow);
  arm.wrist.copy(tWrist);
  drawArm(arm, tAxis, tPole);
}

// Draws the sleeve and bracer from the arm's joints. `hinge` is the elbow's axis, square to the
// arm, and `pole` is the way the elbow points. The caller places the hand.
export function drawArm(arm, hinge, pole) {
  sweepLimb(arm.skin, arm.shoulder, arm.elbow, arm.wrist, hinge);
  // Bracer over the outside of the forearm.
  tA.subVectors(arm.elbow, arm.wrist).normalize();
  tB.copy(pole).addScaledVector(tA, -tA.dot(pole)).normalize();
  arm.bracer.quaternion.setFromRotationMatrix(tMatrix.makeBasis(tC.crossVectors(tA, tB), tA, tB));
  arm.bracer.position.lerpVectors(arm.elbow, arm.wrist, 0.475);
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
  state.aimYaw = 0;
  if (!state.hasAim) return out.set(0, -0.15, 1).normalize();
  tA.copy(state.aim);
  state.rig.worldToLocal(tA).sub(origin);
  const yaw = Math.atan2(tA.x, tA.z);
  const pitch = Math.atan2(tA.y, Math.hypot(tA.x, tA.z));
  const facing = 1 - smoothstep(Math.abs(yaw), Math.PI * 0.36, Math.PI * 0.6);
  const y = clamp(yaw, -AIM_YAW_LIMIT, AIM_YAW_LIMIT) * facing;
  state.aimYaw = y;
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
  const { roll, guard } = poseBlade(state, rightHand, rightRod, rightPole, leftHand);
  const knife = state.weapons.knife;
  rightHand.y -= .4 * state.draw;
  rightRod.y -= .7 * state.draw;
  place(knife, GRIPS.knife.right, rightHand, rightRod);
  knife.rotateY(roll);
  leftRod.lerp(SIDE, guard);
  leftPole.lerp(HOLD_POLE.left, guard);
}

function poseMaula(state) {
  // Half-raised with a bent elbow; the arm straightens to shoot.
  tGrip.set(lerp(-0.96, -0.79, state.raise), lerp(2.72, 3.4, state.raise), lerp(0.55, 0.25, state.raise));
  aimFrom(state, tGrip, tRod);
  carry(state, tRod);
  rightHand.copy(tGrip).addScaledVector(tRod, lerp(0.5, 1.31, state.raise) - (state.recoil * 0.35));
  rightHand.y -= .53 * state.draw;
  tRod.y += state.recoil * .38 - .75 * state.draw;

  // Reload: bring the pistol to the chest, muzzle up, and work the chamber with the left hand.
  const away = smoothstep(state.reload, .07, .29) * (1 - smoothstep(state.reload, .76, 1));
  const pull = smoothstep(state.reload, .36, .436) * (1 - smoothstep(state.reload, .48, .57));
  if (away > 0) {
    rightHand.lerp(tA.set(-.82, 2.86, 1.06), away);
    tRod.normalize().lerp(tB.set(.07, .84, .54), away);
  }
  const weapon = state.weapons.maula;
  weapon.userData.lever.rotation.z = -.7 + .65 * pull;
  weapon.userData.vial.emissiveIntensity = lerp(.1, .75, 1 - away);
  const spark = weapon.userData.spark;
  spark.visible = state.recoil > .55;
  if (spark.visible) {
    spark.material.opacity = state.recoil ** 3;
    spark.scale.setScalar(.7 * state.recoil);
  }
  // Leave space for the folded elbow when running with the pistol low.
  const shoulder = state.arms.right.shoulder;
  rightHand.sub(shoulder).clampLength(0.4 + WRIST, GRIP_REACH).add(shoulder);
  place(weapon, GRIPS.maula.right, rightHand, tRod);
  rightRod.copy(SIDE).applyQuaternion(weapon.quaternion);
  if (away > 0) {
    onWeapon(weapon, GRIPS.maula.chamber, tA);
    tA.addScaledVector(tRod, -.23 * pull);
    leftHand.lerp(tA, away);
    leftRod.lerp(tB.copy(UP).applyQuaternion(weapon.quaternion), away);
    leftPole.lerp(HOLD_POLE.left, away);
  }
}

function poseLongGun(state) {
  // Butt in the right shoulder, both hands on, chest turned side-on.
  const weapon = state.weapons[state.weapon];
  const shoulderFired = state.weapon === "launcher";
  if (shoulderFired) tGrip.set(-.88, 3.62, .02);
  else tGrip.set(-0.56, lerp(2.95, 3.29, state.raise), 0.15);
  aimFrom(state, tGrip, tRod);
  carry(state, tRod);
  if (shoulderFired) {
    // Present the split rails clear of the head at rest. The aim pose
    // and launch point still track the crosshair as soon as we fire.
    tRod.x -= .26 * (1 - state.raise);
    tRod.y += .24 * (1 - state.raise);
    tRod.normalize();
    cycleLauncher(weapon, state.recoil);
  } else if (state.weapon === "rifle") {
    const spark = weapon.userData.spark;
    spark.visible = state.recoil > .65;
    spark.material.opacity = state.recoil ** 3;
    spark.scale.setScalar(.85 * state.recoil);
  }
  tGrip.y -= .46 * state.draw;
  tRod.y -= .7 * state.draw;
  // Move both grips with the stock and lift the muzzle in the plane of
  // aim. The beam stays steady. Recoil is purely visual.
  if (state.recoil > 0 && (shoulderFired || state.weapon === "rifle")) {
    tGrip.addScaledVector(tRod, -state.recoil * (shoulderFired ? .24 : .15));
    tRod.y += state.recoil * (shoulderFired ? .13 : .085);
  }
  place(weapon, ORIGIN, tGrip, tRod);
  // Slide the support hand down the fore-end. At a steep angle the near
  // end can still be too far, so draw the stock in with both hands.
  const { right, under, foreMin, foreMax } = shoulderFired ? GRIPS.launcher : GRIPS.lasgun;
  const shoulder = state.arms.left.shoulder;
  for (let y = foreMax; ; y = Math.max(foreMin, y - 0.05)) {
    onWeapon(weapon, tB.set(under, y, 0), leftHand);
    if (y === foreMin || leftHand.distanceTo(shoulder) <= GRIP_REACH) break;
  }
  tA.subVectors(shoulder, leftHand);
  if (tA.length() > GRIP_REACH) {
    tA.setLength(tA.length() - GRIP_REACH);
    leftHand.add(tA);
    weapon.position.add(tA);
  }
  onWeapon(weapon, right, rightHand);
  rightRod.copy(SIDE).applyQuaternion(weapon.quaternion);
  leftRod.copy(UP).applyQuaternion(weapon.quaternion);
  leftPole.copy(HOLD_POLE.left);
}

const POSES = { knife: poseKnife, maula: poseMaula, lasgun: poseLongGun, rifle: poseLongGun, launcher: poseLongGun };

// Places the legs, head, arms and weapon from the figure's current state. Has no memory of its own, so
// it can be called again within a frame (to read the muzzle) and gives the same answer.
export function solveFigure(figure, glider) {
  const data = figure.userData;
  const state = data.armState;
  if (!state) return;
  poseRoll(figure);
  if (data.deathBody) return data.deathBody.pose(); // limp: death.js places every joint
  const spread = glider?.active ? glider.spread : 0;
  if (spread > 0) {
    data.kneeFold = 0;
    data.legs[0].rotation.x = (0.46 + glider.bank * 0.24) * spread;
    data.legs[1].rotation.x = (0.58 - glider.bank * 0.24) * spread;
  }
  solveLegs(data);
  const chest = state.chest;
  chest.rotation.y = (state.twist + (data.strideTwist ?? 0)) * (1 - (data.rollTuck || 0));
  for (const side of ["left", "right"]) {
    state.arms[side].shoulder.copy(SHOULDER[side]).applyQuaternion(chest.quaternion)
      .add(chest.position).sub(state.rig.position);
  }
  poseHead(data.head, state);
  if (data.rollTuck) {
    data.head.rotation.order = "YXZ";
    const chin = lerp(1.94, .67, smoothstep(data.rollPhase, .48, .76));
    data.head.rotation.x = lerp(data.head.rotation.x, chin, data.rollTuck);
    data.head.rotation.y = lerp(data.head.rotation.y, .48, data.rollTuck);
  }
  const swing = Math.sin(data.stride ?? 0) * 0.7 * (data.strideAmount ?? 0) * (1 - 0.55 * data.crouchAmount);
  const hang = (side, out) => {
    const shoulder = side === 1 ? state.arms.left.shoulder : state.arms.right.shoulder;
    return out.set(0.79 * side, shoulder.y - 1.785 + 0.46 * swing * swing + 0.46 * data.crouchAmount, shoulder.z + 0.155 + 0.55 * data.crouchAmount - side * swing);
  };

  hang(1, leftHand);
  leftRod.copy(AHEAD);
  leftPole.copy(HANG_POLE.left);
  rightPole.copy(HOLD_POLE.right);
  POSES[state.weapon](state);
  if (state.stow > 0) {
    rightHand.lerp(hang(-1, tA), state.stow);
    rightRod.lerp(AHEAD, state.stow);
    rightPole.lerp(HANG_POLE.right, state.stow);
    if (state.weapon !== "knife") {
      leftHand.lerp(hang(1, tA), state.stow);
      leftRod.lerp(AHEAD, state.stow);
      leftPole.lerp(HANG_POLE.left, state.stow);
    }
  }
  if (data.swimming) {
    const sweep = Math.cos(data.stroke), lift = Math.sin(data.stroke);
    leftHand.set(1.2, 3.7 + .65 * lift, .48 + 1.1 * sweep);
    rightHand.set(-1.2, 3.7 - .65 * lift, .48 - 1.1 * sweep);
  }
  if (data.cloakReach) {
    leftHand.lerp(tA.set(.65, 4.65, .06), data.cloakReach);
    rightHand.lerp(tA.set(-.65, 4.65, .06), data.cloakReach);
  }
  if (data.rollTuck) rollHands(data);
  const ride = data.ridePose ?? 0;
  if (ride > 0) {
    leftHand.lerp(tA.set(0.55, 2.7, 1.75), ride);
    leftRod.lerp(SIDE, ride);
    leftPole.lerp(HOLD_POLE.left, ride);
  }
  const climb = data.climbAmount ?? 0;
  if (climb > 0) {
    const step = Math.sin(data.climbPhase ?? 0) * 0.42;
    leftHand.lerp(tA.set(0.72, 4.72 + step, 0.85), climb);
    rightHand.lerp(tA.set(-0.72, 4.72 - step, 0.85), climb);
    leftRod.lerp(SIDE, climb);
    rightRod.lerp(SIDE, climb);
    leftPole.lerp(tA.set(1, -0.5, -0.2), climb);
    rightPole.lerp(tA.set(-1, -0.5, -0.2), climb);
  }
  if (spread > 0) {
    data.kneeFold = 0;
    // Both suspension lines follow the actual fists as the pilot banks.
    leftHand.lerp(tA.set(1.44, 4.62 + glider.bank * 0.52, 0.87), spread);
    rightHand.lerp(tA.set(-1.44, 4.62 - glider.bank * 0.52, 0.87), spread);
    leftRod.lerp(UP, spread);
    rightRod.lerp(UP, spread);
    leftPole.lerp(tA.set(1, -0.5, -0.2), spread);
    rightPole.lerp(tA.set(-1, -0.5, -0.2), spread);
  }
  const free = (1 - climb) * (1 - spread);
  const leftBusy = POSES[state.weapon] === poseLongGun || (state.weapon === "maula" && state.reload > 0);
  relaxHand(state.arms.left, free * (1 - ride) * (leftBusy ? state.stow : 1));
  relaxHand(state.arms.right, free * state.stow);
  reach(state.arms.left, leftHand, leftRod, leftPole);
  reach(state.arms.right, rightHand, rightRod, rightPole, state.weapon === "knife" && !state.stow && free === 1);
  // The elbow solver can shorten a reach. Keep the grip at the actual fist.
  if (state.weapon === "knife") state.weapons.knife.position.copy(state.arms.right.hand.position);
  updateKnifeTrail(state);
}

// How far the chest turns: side-on behind the lasgun, right shoulder forward for the pistol,
// winding up and through with the knife, and partly round to follow the aim.
function chestTwist(state) {
  if (POSES[state.weapon] === poseLongGun) return -0.62 + (state.aimYaw * 0.55);
  if (state.weapon === "maula") return (0.12 + (0.3 * state.raise)) + (state.aimYaw * 0.55);
  return knifeTurn(state.swingId, state.swing);
}

// Advances the smoothed parts of the pose. Call once per frame, then solveFigure.
export function advanceArms(figure, { weapon, holstered, raised, swing, swingId = 0, recoil, reload, aim }, delta) {
  const state = figure.userData.armState;
  if (!state) return;
  const next = weapon in POSES ? weapon : "knife";
  // While the hand model is hidden, ease the empty arms to the sides.
  // Once it appears, lift the weapon and solve both grips together.
  if (state.weapon !== next || state.stow > 0) {
    state.draw = 1;
    state.raise = 0;
  }
  state.weapon = next;
  state.stow = holstered ? damp(state.stow, 1, 14, delta) : 0;
  state.draw = raised || (next === "knife" && swing < 1) ? 0 : Math.max(0, state.draw - delta * 5);
  state.raise = raised ? 1 : damp(state.raise, 0, 6, delta); // up at once to shoot, eases down
  state.swing = swing;
  state.swingId = swingId;
  state.recoil = recoil;
  state.reload = reload;
  state.hasAim = Boolean(aim);
  if (aim) state.aim.copy(aim);
  const free = (1 - state.stow) * (1 - (figure.userData.climbAmount ?? 0));
  state.twist = damp(state.twist, chestTwist(state) * free, 15, delta);
}
