// Jointed arms and hands. Rendering only. A weapon is placed first, then each arm bends at the
// elbow to put its hand on the grip, so hands stay on weapons at any aim angle. The player and
// remote players use the same poses; weapon-pose.js decides what each figure is doing.
//
// Positions are in the figure's own space: it faces +Z and its right hand is on the -X side.
import * as THREE from "three";

const UPPER = 1.04;   // shoulder to elbow
const LOWER = 0.98;   // elbow to wrist
const WRIST = 0.2;    // wrist to the middle of the fist
const MAX_REACH = UPPER + LOWER + WRIST - 0.04;
const SHOULDER = { left: new THREE.Vector3(0.86, 3.08, 0.04), right: new THREE.Vector3(-0.86, 3.08, 0.04) };
const AIM_YAW_LIMIT = THREE.MathUtils.degToRad(60);
const AIM_PITCH_LIMIT = THREE.MathUtils.degToRad(75);

// Where hands go on each weapon, in the weapon model's space: +Y along the barrel or blade,
// +X up. The guns are in weapon-models.js.
const GRIPS = {
  knife: { right: new THREE.Vector3(0, 0, 0) },
  maula: { right: new THREE.Vector3(-0.11, -0.02, 0), chamber: new THREE.Vector3(0.36, 0.2, 0) },
  lasgun: { right: new THREE.Vector3(-0.23, 0.68, 0), under: -0.1, foreMin: 1.4, foreMax: 1.78 },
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
const rightPole = vec(0, 0, 0), leftPole = vec(0, 0, 0);
const HANG_POLE = { left: vec(0.45, 0, -1), right: vec(-0.45, 0, -1) };   // elbows back when arms hang
const HOLD_POLE = { left: vec(0.45, -1, -0.1), right: vec(-0.55, -1, -0.25) }; // and down when holding
const rightHand = vec(0, 0, 0), leftHand = vec(0, 0, 0), rightRod = vec(0, 0, 0), leftRod = vec(0, 0, 0);
const tMatrix = new THREE.Matrix4();

// The arm is one skin swept from shoulder to wrist and rounded at the elbow, so it bends without
// a seam. Each row is a ring: how far along the arm (0 shoulder, 0.5 elbow, 1 wrist), its radius,
// and the part it starts when the material changes there.
const RINGS = [
  [0, 0.27, "sleeve"], [0.07, 0.31], [0.16, 0.3], [0.26, 0.262], [0.35, 0.25], [0.42, 0.225], [0.47, 0.232],
  [0.5, 0.225], [0.53, 0.235], [0.58, 0.225], [0.63, 0.24], [0.645, 0.2],
  [0.645, 0.185, "forearm"], [0.7, 0.182], [0.76, 0.168], [0.82, 0.152],
  [0.82, 0.19, "glove"], [0.84, 0.2], [0.87, 0.185], [0.93, 0.15], [1, 0.128], [1.05, 0.12],
];
const SIDES = 14;
const ELBOW_ROUND = 0.13; // how much of the arm either side of the elbow is curved

function buildArmSkin(materials, makeMesh) {
  const count = RINGS.length * SIDES;
  const position = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const normal = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const parts = {};
  let part = null;
  RINGS.forEach((ring, i) => {
    if (ring[2]) part = parts[ring[2]] = [];
    if (i === RINGS.length - 1 || RINGS[i + 1][2]) return;
    for (let k = 0; k < SIDES; k += 1) {
      const a = (i * SIDES) + k, b = (i * SIDES) + ((k + 1) % SIDES);
      part.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
    }
  });
  const group = new THREE.Group();
  for (const [name, index] of Object.entries(parts)) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", position);
    geometry.setAttribute("normal", normal);
    geometry.setIndex(index);
    const mesh = makeMesh(geometry, materials[name]);
    mesh.frustumCulled = false; // the shape changes every frame, so its bounds are never current
    group.add(mesh);
  }
  return { group, position, normal };
}

const kP = vec(0, 0, 0), kT = vec(0, 0, 0), kN = vec(0, 0, 0), kB = vec(0, 0, 0), kA = vec(0, 0, 0), kC = vec(0, 0, 0);
function sweepArm(skin, shoulder, elbow, wrist, bendAxis) {
  const point = (t, out) => (t < 0.5 ? out.lerpVectors(shoulder, elbow, t * 2) : out.copy(elbow).addScaledVector(kC.subVectors(wrist, elbow), (t - 0.5) * 2));
  const positions = skin.position.array, normals = skin.normal.array;
  kN.copy(bendAxis);
  let at = 0;
  for (const [t, radius] of RINGS) {
    const u = (t - (0.5 - ELBOW_ROUND)) / (2 * ELBOW_ROUND);
    if (u > 0 && u < 1) {
      // Quadratic curve through the elbow in place of a hard corner.
      point(0.5 - ELBOW_ROUND, kA);
      point(0.5 + ELBOW_ROUND, kB);
      kP.copy(kA).multiplyScalar((1 - u) * (1 - u)).addScaledVector(elbow, 2 * u * (1 - u)).addScaledVector(kB, u * u);
      kT.subVectors(elbow, kA).multiplyScalar(1 - u).addScaledVector(kB.sub(elbow), u).normalize();
    } else {
      point(t, kP);
      kT.subVectors(t < 0.5 ? elbow : wrist, t < 0.5 ? shoulder : elbow).normalize();
    }
    kB.crossVectors(kT, kN).normalize();
    for (let k = 0; k < SIDES; k += 1) {
      const angle = (k / SIDES) * Math.PI * 2, c = Math.cos(angle), n = Math.sin(angle);
      for (const axis of ["x", "y", "z"]) {
        const out = (kN[axis] * c) + (kB[axis] * n);
        normals[at] = out;
        positions[at] = kP[axis] + (out * radius);
        at += 1;
      }
    }
  }
  skin.position.needsUpdate = true;
  skin.normal.needsUpdate = true;
}

function buildFist(material, makeMesh) {
  // Closed around local X, which runs along whatever is held. The wrist is on the -Y side.
  const hand = new THREE.Group();
  const back = makeMesh(new THREE.SphereGeometry(0.15, 14, 10), material);
  back.scale.set(1.12, 0.78, 0.92);
  back.position.y = -0.09;
  hand.add(back);
  for (let i = 0; i < 4; i += 1) {
    const finger = makeMesh(new THREE.TorusGeometry(0.105 - (i === 3 ? 0.012 : 0), 0.044, 7, 12, Math.PI * 1.35), material);
    finger.rotation.set(0, Math.PI / 2, 0);
    finger.rotateZ(-Math.PI * 0.42);
    finger.position.x = -0.123 + (i * 0.079);
    hand.add(finger);
  }
  // Fills the fist, so it is not hollow when empty. Grips are thicker and cover it.
  const core = makeMesh(new THREE.CapsuleGeometry(0.075, 0.17, 4, 10), material);
  core.rotation.z = Math.PI / 2;
  hand.add(core);
  const thumb = makeMesh(new THREE.CapsuleGeometry(0.046, 0.13, 4, 8), material);
  thumb.position.set(0.1, 0.01, 0.135);
  thumb.rotation.set(0.25, 0, 0.95);
  hand.add(thumb);
  return hand;
}

// Shoulder armour: a domed plate with a dark rim. It rides on the arm, not the chest.
function buildPauldron(plate, trim, makeMesh) {
  const group = new THREE.Group();
  const dome = makeMesh(new THREE.SphereGeometry(0.42, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.44), plate);
  dome.scale.set(1, 0.86, 1.08);
  const rim = makeMesh(new THREE.TorusGeometry(0.413, 0.026, 6, 24), trim);
  rim.rotation.x = Math.PI / 2;
  rim.scale.set(1, 1.08, 1);
  rim.position.y = 0.068;
  group.add(dome, rim);
  return group;
}

export function createArms({ makeMesh, sleeve, forearm, plate, trim, glove, weapons, chest }) {
  const rig = new THREE.Group();
  const arms = {};
  const plateMaterial = plate.clone();
  plateMaterial.side = THREE.DoubleSide;
  plateMaterial.flatShading = false;
  for (const side of ["left", "right"]) {
    const skin = buildArmSkin({ sleeve, forearm, glove }, makeMesh);
    const pauldron = buildPauldron(plateMaterial, trim, makeMesh);
    const bracer = makeMesh(new THREE.CylinderGeometry(0.222, 0.212, 0.27, 14, 1, true, -Math.PI * 0.42, Math.PI * 0.84), plateMaterial);
    const hand = buildFist(glove, makeMesh);
    rig.add(skin.group, pauldron, bracer, hand);
    arms[side] = { skin, pauldron, bracer, hand };
  }
  for (const weapon of Object.values(weapons)) rig.add(weapon);
  return {
    rig, arms, weapons, chest,
    weapon: "knife", aim: vec(0, 0, 0), hasAim: false, aimYaw: 0,
    raise: 0, stow: 0, swing: 1, recoil: 0, reload: 0, twist: 0,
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

const tShoulder = vec(0, 0, 0), tWrist = vec(0, 0, 0), tAxis = vec(0, 0, 0);
function shoulderAt(side, twist, out) {
  return out.copy(SHOULDER[side]).applyAxisAngle(UP, twist);
}

// Bends one arm so the fist is at `target`, closed around the direction `rod`.
function reach(arm, side, target, rod, pole, twist) {
  shoulderAt(side, twist, tShoulder);
  tA.copy(rod).normalize();
  // Twice: the first pass finds which way the forearm comes in, which sets where the wrist is.
  tWrist.copy(target);
  for (let pass = 0; pass < 2; pass += 1) {
    bend(tShoulder, tWrist, pole);
    tB.subVectors(tWrist, tElbow).normalize();
    tC.copy(tB).addScaledVector(tA, -tA.dot(tB));
    if (tC.lengthSq() < 0.02) tC.copy(Math.abs(tA.y) < 0.9 ? UP : AHEAD).addScaledVector(tA, -tA.dot(Math.abs(tA.y) < 0.9 ? UP : AHEAD));
    tC.normalize().lerp(tB, 0.35).normalize(); // a wrist only bends so far
    tWrist.copy(target).addScaledVector(tC, -WRIST);
  }
  bend(tShoulder, tWrist, pole);
  arm.hand.position.copy(tWrist).addScaledVector(tC, WRIST);
  tB.copy(tC).addScaledVector(tA, -tA.dot(tC)).normalize();
  arm.hand.quaternion.setFromRotationMatrix(tMatrix.makeBasis(tA, tB, tC.crossVectors(tA, tB)));

  tAxis.crossVectors(tReach, tPole).normalize();
  sweepArm(arm.skin, tShoulder, tElbow, tWrist, tAxis);

  // The pauldron sits on the outside of the shoulder and tips up as the arm lifts.
  const outward = side === "left" ? 1 : -1;
  tA.subVectors(tShoulder, tElbow).normalize();
  tB.set(outward, 0, 0).applyAxisAngle(UP, twist).multiplyScalar(0.55).addScaledVector(tA, 0.45).addScaledVector(UP, 0.65).normalize();
  arm.pauldron.quaternion.setFromUnitVectors(UP, tB);
  arm.pauldron.position.copy(tShoulder).addScaledVector(tB, 0.03);

  // Bracer over the outside of the forearm.
  tA.subVectors(tElbow, tWrist).normalize();
  tB.copy(tPole).addScaledVector(tA, -tA.dot(tPole)).normalize();
  arm.bracer.quaternion.setFromRotationMatrix(tMatrix.makeBasis(tC.crossVectors(tA, tB), tA, tB));
  arm.bracer.position.lerpVectors(tElbow, tWrist, 0.475);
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
    leftPole.lerp(HOLD_POLE.left, away);
  }
}

function poseLasgun(state) {
  // Butt in the right shoulder, both hands on, chest turned side-on.
  const weapon = state.weapons.lasgun;
  tGrip.set(-0.78, lerp(2.6, 2.84, state.raise), 0.24);
  aimFrom(state, tGrip, tRod);
  carry(state, tRod);
  place(weapon, ORIGIN, tGrip, tRod);
  onWeapon(weapon, GRIPS.lasgun.right, rightHand);
  rightRod.copy(SIDE).applyQuaternion(weapon.quaternion);
  // The left hand holds as far forward as it can reach.
  for (let y = GRIPS.lasgun.foreMax; ; y -= 0.05) {
    onWeapon(weapon, tB.set(GRIPS.lasgun.under, y, 0), tA);
    if (y <= GRIPS.lasgun.foreMin || tA.distanceTo(shoulderAt("left", state.twist, tB)) < MAX_REACH - 0.12) break;
  }
  leftHand.copy(tA);
  leftRod.copy(UP).applyQuaternion(weapon.quaternion);
  leftPole.copy(HOLD_POLE.left);
}

const POSES = { knife: poseKnife, maula: poseMaula, lasgun: poseLasgun };

// Places both arms and the weapon from the figure's current state. Has no memory of its own, so
// it can be called again within a frame (to read the muzzle) and gives the same answer.
export function solveArms(figure) {
  const data = figure.userData;
  const state = data.armState;
  if (!state) return;
  const swing = Math.sin(data.stride ?? 0) * 0.7 * (data.strideAmount ?? 0);
  const hang = (side, out) => out.set(side * 1.13, 1.06 + (Math.abs(swing) * 0.2), 0.3 - (side * swing));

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
  state.chest.rotation.y = state.twist;
  reach(state.arms.left, "left", leftHand, leftRod, leftPole, state.twist);
  reach(state.arms.right, "right", rightHand, rightRod, rightPole, state.twist);
}

// How far the chest turns: side-on behind the lasgun, right shoulder forward for the pistol,
// winding up and through with the knife, and partly round to follow the aim.
function chestTwist(state) {
  if (state.weapon === "lasgun") return -0.62 + (state.aimYaw * 0.55);
  if (state.weapon === "maula") return (0.12 + (0.3 * state.raise)) + (state.aimYaw * 0.55);
  if (state.swing >= 1) return 0;
  return state.swing < 0.12 ? -0.5 : 0.55 * (1 - smoothstep(state.swing, 0.35, 1));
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
  const free = (1 - state.stow) * (1 - (figure.userData.climbAmount ?? 0));
  state.twist = damp(state.twist, chestTwist(state) * free, 15, delta);
}
