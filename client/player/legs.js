// Grounded strides are solved from the feet. Climbing, riding and airborne poses
// turn each hip directly (hips[i].rotation.x, positive is back). Rendering only.
import * as THREE from "three";
import { contour } from "./figure-shape.js";
import { createLimbSkin, sweepLimb } from "./limb-skin.js";

// All dimensions are in figure space, before lifting the soles to y=0.
export const HIP_Y = 1.93;
export const WAIST_Y = HIP_Y + 0.16;
export const SOLE = -0.56;
const THIGH = 1.15;
const SHIN = 1.105;
const HEEL = 0.275; // ankle to ground

// Thigh, gathered knee, calf, boot cuff and ankle. 0 hip, 0.5 knee, 1 ankle.
const RINGS = [
  [-0.1, 0.16, "trousers"], [0, 0.27], [0.09, 0.282], [0.2, 0.263], [0.3, 0.235],
  [0.35, 0.212], [0.375, 0.222], [0.4, 0.2], [0.417, 0.21], [0.445, 0.18],
  [0.43, 0.192, "knee"], [0.445, 0.196], [0.47, 0.186], [0.5, 0.19], [0.55, 0.175],
  [0.575, 0.188], [0.6, 0.195], [0.635, 0.199], [0.655, 0.182],
  [0.64, 0.19, "boot"], [0.65, 0.207], [0.675, 0.206], [0.685, 0.193],
  [0.72, 0.192], [0.79, 0.174], [0.9, 0.137], [0.96, 0.129], [1.045, 0.133],
];
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const HINGE = vec(1, 0, 0);
const hip = vec(), knee = vec(), ankle = vec();

// Round the toe and narrow the heel around the ankle. Keep the same
// forward offset as the centre of the sole stamped on sand.
function bootPart(rows) {
  return contour(rows, (p, a) => {
    const fore = Math.cos(a);
    p.x *= 1 + 0.15 * fore + 0.45 * fore * fore;
    p.y += 0.036 * Math.max(0, fore) ** 6;
  }, 20);
}

export function createLegs({ makeMesh, trousers, sole }) {
  const rig = new THREE.Group();
  const leather = new THREE.MeshStandardMaterial({ color: 0x4a3527, roughness: 0.8 });
  const hips = [], legs = [];
  const base = -HEEL;
  for (const side of [-1, 1]) {
    const skin = createLimbSkin(RINGS, { trousers, knee: sole, boot: leather }, makeMesh);
    const foot = new THREE.Group();
    foot.add(
      makeMesh(bootPart([
        [base + 0.052, 0.138, 0.3, 0.128], [-0.154, 0.14, 0.31, 0.131], [-0.118, 0.134, 0.29, 0.115],
        [-0.074, 0.128, 0.187, 0.045], [0.012, 0.127, 0.136], [0.09, 0.128, 0.126],
      ]), leather),
      makeMesh(bootPart([
        [base, 0, 0, 0.13], [base, 0.142, 0.303, 0.13], [base + 0.02, 0.15, 0.32, 0.13],
        [base + 0.064, 0.149, 0.319, 0.13], [base + 0.078, 0.132, 0.295, 0.13],
      ]), sole)
    );
    const strap = makeMesh(new THREE.TorusGeometry(0.136, 0.018, 6, 18), sole);
    strap.rotation.x = Math.PI / 2;
    strap.position.y = 0.07;
    foot.add(strap);
    rig.add(skin.group, foot);
    hips.push(new THREE.Object3D());
    legs.push({ side, skin, foot, hip: vec(), knee: vec(), ankle: vec() }); // joints as last drawn
  }
  return { rig, hips, legs };
}

// During a stride the stance foot travels backwards under the pelvis.
// Solve the knee from the planted ankle, then lift the heel as the foot
// swings forward. A long running stride can take both feet off the ground.
function groundStep(leg, data) {
  const phase = data.stride, walk = data.strideAmount ?? 0;
  const idle = Math.max(0, 1 - walk * 2);
  const swing = Math.max(0, leg.side * Math.cos(phase));
  const lift = swing * walk * (1 - 0.55 * data.crouchAmount);
  const travel = leg.side * Math.sin(phase);
  const z = travel * (data.strideReach ?? 0) + leg.side * 0.21 * idle;
  const toeOff = THREE.MathUtils.smoothstep(-travel, 0.28, 0.96);
  const pitch = Math.min(1, walk) * (0.65 * toeOff + 0.58 * swing) * (1 - 0.5 * data.crouchAmount);
  const ankleHeight = HEEL * Math.cos(pitch) + 0.38 * Math.sin(pitch);
  ankle.set(leg.side * .3, SOLE + ankleHeight + lift * .4, z);
  leg.foot.rotation.set(pitch, leg.side * idle * 0.14, 0, "YXZ");
  if (data.rollTuck) rollStep(leg, data);

  // Both a stride and a roll use the same two-bone bend from the ankle.
  const dy = hip.y - ankle.y, dz = ankle.z - hip.z;
  const length = THREE.MathUtils.clamp(Math.hypot(dy, dz), .3, THIGH + SHIN - .005);
  const angle = Math.atan2(dz, dy);
  const bend = Math.acos((THIGH ** 2 + length ** 2 - SHIN ** 2) / (2 * THIGH * length));
  knee.set((hip.x + leg.side * 0.346) / 2 + leg.side * 0.12 * data.crouchAmount, hip.y - THIGH * Math.cos(angle + bend), hip.z + THIGH * Math.sin(angle + bend));
  ankle.y = hip.y - length * Math.cos(angle);
  ankle.z = hip.z + length * Math.sin(angle);
}

// Push off the trailing boot and bring the leading knee through first.
// Transform each ground contact back into leg space before folding the ankle in.
function rollStep(leg, { rollPhase: t, rollPivot: pivot, rollTuck: amount }) {
  const { smoothstep, lerp } = THREE.MathUtils;
  const lead = leg.side > 0;
  const up = smoothstep(t, lead ? .15 : .24, lead ? .36 : .46);
  const fold = up * (1 - smoothstep(t, lead ? .53 : .61, lead ? .74 : .84));
  const plantZ = t < .5 ? (lead ? 1.18 : -.18) - 7 * t : (lead ? .89 : -.25) - 5 * (t - .77);
  const pitch = lerp(leg.foot.rotation.x, t < .5 ? .95 : lead ? 0 : .65, amount);
  const heel = HEEL * Math.cos(pitch) + .40 * Math.sin(pitch);
  const { x: turn, z: bank } = pivot.rotation;
  const y = (heel - pivot.position.y - Math.sin(bank) * ankle.x) / Math.cos(bank);
  const z = lerp(ankle.z, plantZ, amount) - pivot.position.z;
  ankle.y = lerp(SOLE + y * Math.cos(turn) + z * Math.sin(turn), hip.y - .56, fold);
  ankle.z = lerp(z * Math.cos(turn) - y * Math.sin(turn), hip.z + (lead ? .8 : .52), fold);
  leg.foot.rotation.x = lerp(pitch + (t < .5 ? 0 : 2 * Math.PI) - turn, .72, fold);
}

// Draws one leg from its joints. `hinge` is the knee's axis, square to the leg.
export function drawLeg(leg, hinge) {
  sweepLimb(leg.skin, leg.hip, leg.knee, leg.ankle, hinge);
  leg.foot.position.copy(leg.ankle);
}

export function solveLegs(data) {
  const { legs, hips } = data.legRig;
  const climb = data.climbAmount ?? 0;
  const ride = data.ridePose ?? 0;
  legs.forEach((leg, i) => {
    hip.set(leg.side * 0.253, 0, 0).applyQuaternion(data.pelvis.quaternion);
    hip.add(data.pelvis.position);
    hip.y += SOLE;
    if ((data.strideGrounded !== false || data.crouchAmount > 0) && !climb && !ride) {
      groundStep(leg, data);
    } else {
      // In the air, on a wall or riding, the pose drives the thigh directly.
      const thigh = hips[i].rotation.x - 0.13 - 0.32 * climb - 0.3 * ride;
      const fold = climb || ride || data.swimming ? 0 : data.kneeFold || 0;
      const shin = thigh + 0.34 + 1.03 * climb + 0.48 * ride + fold * (data.leadLeg === i ? 1.45 : .85);
      knee.set(leg.side * 0.047, -Math.cos(thigh) * THIGH, -Math.sin(thigh) * THIGH).add(hip);
      ankle.set(0, -Math.cos(shin) * SHIN, -Math.sin(shin) * SHIN).add(knee);
      leg.foot.rotation.set(0.26 * (1 - climb), 0, 0);
    }
    leg.hip.copy(hip);
    leg.knee.copy(knee);
    leg.ankle.copy(ankle);
    drawLeg(leg, HINGE);
  });
}
