// Rendering only. Each accepted swing has an eight-bit serial shared by both clients.
// Hand positions are in the arm rig's coordinates, facing +Z, right shoulder at -X.
import * as THREE from "three";

const { smoothstep, lerp } = THREE.MathUtils;
const v = (x, y, z) => new THREE.Vector3(x, y, z);
const carry = v(-1.06, 2.12, .76);
const rest = v(-.3, .6, .75);
const curve = (a,b,c) => new THREE.QuadraticBezierCurve3(a,b,c);

const strokes = [
  { // Forehand, across the chest and down to the opposite hip.
    hand: curve(v(-1.53,3.34,.82), v(-.55,3.36,2.43), v(.56,2.57,.91)),
    blade: curve(v(-.54,.78,.53), v(.06,-.19,1.63), v(.93,-.36,.29)),
    roll: -1.97, wind: -.25, turn: .78, elbow: -.28, guard: v(.84,3.51,.51),
  },
  { // Backhand, drawing up and out from the far side.
    hand: curve(v(.21,2.66,.93), v(-.32,2.87,2.4), v(-1.77,3.84,.8)),
    blade: curve(v(.69,-.29,.71), v(-.29,.38,1.38), v(-.86,.54,.34)),
    roll: 1.04, wind: .55, turn: -.42, elbow: .14, guard: v(.67,3.32,.82),
  },
  { // Point first. Keep the elbow in and withdraw along the line of attack.
    hand: curve(v(-1.13,2.56,.61), v(-.42,3.02,1.9), v(-.29,3.16,1.99)),
    blade: curve(v(.3,.28,1), v(.12,.09,1), v(.04,.03,1)),
    roll: -.74, wind: -.21, turn: .7, elbow: -.92, guard: v(.82,3.22,.49),
  },
  { // High, nearly vertical chop with a low follow-through.
    hand: curve(v(-.92,4.5,.68), v(-.52,4.12,2.12), v(-.34,2.36,1.12)),
    blade: curve(v(-.2,1,.26), v(.13,.18,1.86), v(.15,-.85,.43)),
    roll: -2.88, wind: -.16, turn: .52, elbow: .35, guard: v(.87,2.87,.68),
  },
];
const strokeFor = serial => strokes[(serial - 1) & 3];

export function knifeTurn(serial, t) {
  const stroke = strokeFor(serial);
  return lerp(stroke.wind, stroke.turn, smoothstep(t, .035, .28)) * (1 - smoothstep(t, .33, .88));
}

const pole = new THREE.Vector3();
export function poseBlade(state, hand, blade, elbow, guardHand) {
  const t = state.swing;
  const stroke = strokeFor(state.swingId);
  const cut = smoothstep(t, .055, .345);
  const recover = smoothstep(t, .35, .95);
  const weight = smoothstep(t, 0, .105) * (1 - recover);
  stroke.hand.getPoint(cut, hand).lerp(carry, 1 - weight);
  hand.y -= .85 * recover * (1 - recover);
  stroke.blade.getPoint(cut, blade).lerp(rest, 1 - weight).normalize();
  elbow.lerp(pole.set(-1, stroke.elbow, -.24), weight);
  const guard = smoothstep(t, 0, .19) * (1 - recover) * (1 - state.stow);
  guardHand.lerp(stroke.guard, guard);
  return { roll: stroke.roll * weight, guard };
}

// A short translucent ribbon between the actual tip and edge positions. Keep it
// in the rig so sprinting or turning cannot stretch the trail behind the player.
const SAMPLES = 18;
const edge = new THREE.Vector3();
function createTrail(rig) {
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(SAMPLES * 6), 3).setUsage(THREE.DynamicDrawUsage);
  const colors = new THREE.BufferAttribute(new Float32Array(SAMPLES * 6), 3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("position", positions);
  geometry.setAttribute("color", colors);
  const indices = [];
  for (let i = 0; i < (SAMPLES - 1) * 2; i += 2) indices.push(i,i+1,i+2, i+1,i+3,i+2);
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    opacity: .55, blending: THREE.AdditiveBlending, forceSinglePass: true,
  }));
  mesh.name = "Knife trail";
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  rig.add(mesh);
  return { mesh, positions, colors, times: new Float32Array(SAMPLES), count: 0 };
}

export function updateKnifeTrail(state) {
  const t = state.swing;
  const knife = state.weapons.knife;
  if (state.weapon !== "knife" || !knife.visible || state.stow > .1 || t <= .04 || t >= .54) {
    if (state.trail) {
      state.trail.mesh.visible = false;
      state.trail.count = 0;
    }
    return;
  }
  const trail = state.trail ??= createTrail(state.rig);
  const { mesh, positions, colors, times } = trail;
  if (trail.serial !== state.swingId || t < times[0]) trail.count = 0;
  trail.serial = state.swingId;
  if (t < .38 && (!trail.count || t - times[0] > .001)) {
    positions.array.copyWithin(6, 0, -6);
    times.copyWithin(1, 0, -1);
    times[0] = t;
    trail.count = Math.min(trail.count + 1, SAMPLES);
    knife.updateMatrix();
    edge.set(.08,.57,0).applyMatrix4(knife.matrix).toArray(positions.array, 0);
    edge.set(.17,1.18,0).applyMatrix4(knife.matrix).toArray(positions.array, 3);
    positions.needsUpdate = true;
  }
  for (let i = 0; i < trail.count; i++) {
    const f = 1 - smoothstep(t - times[i], 0, .16);
    colors.setXYZ(2*i, .09*f, .054*f, .024*f);
    colors.setXYZ(2*i+1, f, .86*f, .6*f);
  }
  colors.needsUpdate = true;
  mesh.visible = trail.count > 1;
  mesh.geometry.setDrawRange(0, Math.max(0, trail.count - 1) * 6);
}
