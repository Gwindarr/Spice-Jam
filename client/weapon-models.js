// Dart pistol, rifle and lasgun models. Rendering only.
//
// Drawn side-on: +Y runs along the barrel, +X is up, Z is the thickness. Most parts are
// flat outlines given in [forward, up] pairs and extruded with a bevelled edge. The points hands
// hold are GRIPS in arms.js; move them together with the grips here.
import * as THREE from "three";
import { glowSprite } from "./glow.js";

function toolkit(shadows) {
  const group = new THREE.Group();
  const add = (geometry, material, forward = 0, up = 0, side = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(up, forward, side);
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
    group.add(mesh);
    return mesh;
  };
  const trace = (path, points) => points.forEach(([forward, up], i) => (i ? path.lineTo(up, forward) : path.moveTo(up, forward)));
  const plate = (points, width, material, { bevel = 0.018, hole = null, side = 0 } = {}) => {
    const shape = new THREE.Shape();
    trace(shape, points);
    shape.closePath();
    if (hole) {
      const cut = new THREE.Path();
      trace(cut, hole);
      cut.closePath();
      shape.holes.push(cut);
    }
    const depth = Math.max(0.005, width - (bevel * 2));
    const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2 });
    geometry.translate(0, 0, -depth / 2);
    return add(geometry, material, 0, 0, side);
  };
  // A round part along the barrel, from `start` to `end`.
  const tube = (start, end, radius, material, up = 0, side = 0, endRadius = radius) =>
    add(new THREE.CylinderGeometry(endRadius, radius, end - start, 16), material, (start + end) / 2, up, side);
  const ring = (forward, radius, thickness, material, up = 0) => {
    const mesh = add(new THREE.TorusGeometry(radius, thickness, 8, 20), material, forward, up);
    mesh.rotation.x = Math.PI / 2;
    return mesh;
  };
  return { group, add, plate, tube, ring };
}

const metal = (color, roughness = 0.42, metalness = 0.55) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const glow = (color, emissive, emissiveIntensity) => new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity, roughness: 0.2 });

class Helix extends THREE.Curve {
  constructor(start, end, radius, turns, up) { super(); Object.assign(this, { start, end, radius, turns, up }); }
  getPoint(t, out = new THREE.Vector3()) {
    const angle = t * this.turns * Math.PI * 2;
    return out.set(this.up + (Math.cos(angle) * this.radius), this.start + ((this.end - this.start) * t), Math.sin(angle) * this.radius);
  }
}

// Spring-driven dart pistol: a coil round the barrel and a vial of poison on top.
export function createMaulaPistol(shadows, { flash = true } = {}) {
  const { group, add, plate, tube, ring } = toolkit(shadows);
  const steel = metal(0x565b60);
  const brass = metal(0xb58d4c, 0.36, 0.6);
  const leather = new THREE.MeshStandardMaterial({ color: 0x4a2f20, roughness: 0.85 });
  const poison = glow(0x9be86a, 0x57c92e, 0.75);
  const bore = 0.2;

  plate([[-0.17, 0.12], [-0.2, 0.2], [-0.13, 0.29], [0.02, 0.31], [0.4, 0.31], [0.52, 0.27], [0.52, 0.12], [0.4, 0.06], [0.05, 0.05], [-0.08, 0.06]], 0.17, steel);
  // Raked grip with a flared heel.
  plate([[-0.1, 0.09], [0.1, 0.09], [0.07, -0.08], [0.02, -0.27], [0.04, -0.36], [-0.19, -0.33], [-0.16, -0.2], [-0.12, -0.05]], 0.14, leather, { bevel: 0.035 });
  plate([[0.04, -0.33], [0.05, -0.385], [-0.2, -0.355], [-0.19, -0.3]], 0.16, brass, { bevel: 0.012 });
  // Side plates and their pin.
  for (const side of [-1, 1]) {
    plate([[-0.08, 0.14], [-0.06, 0.24], [0.3, 0.24], [0.38, 0.18], [0.32, 0.12]], 0.02, brass, { bevel: 0.006, side: side * 0.088 });
    const pin = add(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 12), steel, 0.02, 0.19, side * 0.103);
    pin.rotation.x = Math.PI / 2;
  }
  const guard = add(new THREE.TorusGeometry(0.095, 0.016, 8, 18, Math.PI * 1.1), brass, 0.2, 0.05);
  guard.rotation.z = Math.PI * 0.45;
  const trigger = add(new THREE.CapsuleGeometry(0.013, 0.07, 3, 6), steel, 0.18, 0.01);
  trigger.rotation.z = Math.PI / 2 + 0.35;

  tube(0.48, 1.0, 0.042, steel, bore);
  const spring = new THREE.Mesh(new THREE.TubeGeometry(new Helix(0.55, 0.88, 0.066, 7, bore), 110, 0.013, 6), brass);
  spring.castShadow = shadows;
  group.add(spring);
  tube(0.5, 0.56, 0.088, brass, bore);
  tube(0.87, 0.93, 0.08, brass, bore);
  tube(0.95, 1.05, 0.06, steel, bore, 0, 0.066);
  add(new THREE.BoxGeometry(0.05, 0.05, 0.02), steel, 0.99, bore + 0.08);

  const vial = add(new THREE.CapsuleGeometry(0.042, 0.17, 6, 12), poison, 0.2, 0.355);
  vial.castShadow = false;
  for (const forward of [0.09, 0.31]) ring(forward, 0.046, 0.014, brass, 0.355);
  const lever = add(new THREE.CapsuleGeometry(0.018, 0.13, 4, 8), steel, -0.12, 0.33);
  lever.rotation.z = -0.7;
  group.userData.lever = lever;
  group.userData.vial = poison;

  const muzzle = new THREE.Object3D();
  muzzle.position.set(bore, 1.08, 0);
  group.add(muzzle);
  group.userData.muzzle = muzzle;
  if (flash) {
    const spark = glowSprite(0xbaff60);
    spark.visible = false;
    muzzle.add(spark);
    group.userData.spark = spark;
  }
  return group;
}

// Long gun, origin at the butt: open stock, power cell, finned barrel and a pronged emitter.
export function createLasgun(shadows) {
  const { group, add, plate, tube, ring } = toolkit(shadows);
  const steel = metal(0x454b52);
  const dark = metal(0x2c3035, 0.6, 0.35);
  const brass = metal(0xb58d4c, 0.36, 0.6);
  const wood = new THREE.MeshStandardMaterial({ color: 0x573722, roughness: 0.75 });
  const crystal = glow(0xbdf1ff, 0x4fc4f2, 0.9);

  plate([[0.02, 0.07], [0.62, 0.1], [0.62, -0.09], [0.42, -0.12], [0.02, -0.27]], 0.12, wood,
    { bevel: 0.026, hole: [[0.15, -0.01], [0.46, 0.015], [0.44, -0.055], [0.15, -0.15]] });
  plate([[-0.03, 0.085], [0.035, 0.085], [0.035, -0.285], [-0.03, -0.285]], 0.14, dark, { bevel: 0.02 });

  // Receiver.
  plate([[0.54, 0.1], [0.66, 0.15], [1.28, 0.15], [1.46, 0.09], [1.46, -0.1], [1.2, -0.12], [0.9, -0.12], [0.56, -0.09]], 0.18, steel);
  plate([[0.63, -0.08], [0.83, -0.08], [0.78, -0.24], [0.71, -0.43], [0.53, -0.4], [0.6, -0.24]], 0.13, wood, { bevel: 0.032 });
  const guard = add(new THREE.TorusGeometry(0.085, 0.015, 8, 18, Math.PI * 1.1), brass, 0.9, -0.12);
  guard.rotation.z = Math.PI * 0.45;
  // Power cell under the receiver, with charge windows on both sides.
  plate([[1.02, -0.1], [1.26, -0.1], [1.23, -0.27], [1.0, -0.27]], 0.13, dark);
  for (const side of [-1, 1]) {
    plate([[0.72, 0.07], [1.2, 0.07], [1.24, 0.02], [0.72, 0.02]], 0.012, crystal, { bevel: 0.004, side: side * 0.092 });
    plate([[0.72, -0.02], [1.3, -0.02], [1.26, -0.07], [0.72, -0.07]], 0.014, brass, { bevel: 0.004, side: side * 0.09 });
    plate([[1.06, -0.15], [1.2, -0.15], [1.19, -0.23], [1.05, -0.23]], 0.012, crystal, { bevel: 0.004, side: side * 0.066 });
  }

  // Fore-end for the left hand, then the barrel.
  plate([[1.4, 0.03], [1.95, 0.02], [1.9, -0.11], [1.44, -0.12]], 0.16, wood, { bevel: 0.034 });
  tube(1.4, 2.42, 0.052, steel);
  tube(1.44, 1.94, 0.07, dark, 0.045);
  for (let i = 0; i < 5; i += 1) tube(1.99 + (i * 0.062), 2.015 + (i * 0.062), 0.098 - (i * 0.006), brass);
  tube(2.3, 2.42, 0.082, steel, 0, 0, 0.095);
  // Emitter: a crystal held by three prongs.
  const tip = add(new THREE.OctahedronGeometry(0.058, 0), crystal, 2.5);
  tip.scale.set(1, 1.9, 1);
  for (let i = 0; i < 3; i += 1) {
    const angle = (i / 3) * Math.PI * 2;
    const prong = add(new THREE.BoxGeometry(0.03, 0.24, 0.03), steel, 2.51, Math.cos(angle) * 0.085, Math.sin(angle) * 0.085);
    prong.rotation.set(Math.sin(angle) * -0.14, 0, Math.cos(angle) * 0.14);
  }

  // Scope.
  const sight = 0.27;
  tube(0.76, 1.2, 0.045, dark, sight);
  tube(1.18, 1.34, 0.05, dark, sight, 0, 0.068);
  tube(0.7, 0.79, 0.06, dark, sight, 0, 0.05);
  tube(1.335, 1.35, 0.056, crystal, sight);
  for (const forward of [0.84, 1.13]) {
    plate([[forward - 0.03, 0.13], [forward + 0.03, 0.13], [forward + 0.025, 0.25], [forward - 0.025, 0.25]], 0.06, brass, { bevel: 0.008 });
    ring(forward, 0.049, 0.012, brass, sight);
  }

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 2.64, 0);
  group.add(muzzle);
  group.userData.muzzle = muzzle;
  return group;
}

// Short stock, ribbed fore-end, offset sight and a long, banded muzzle.
export function createRifle(shadows) {
  const { group, plate, tube, ring } = toolkit(shadows);
  const dark = metal(0x272420), receiver = metal(0x716354), brass = metal(0xd59b49);
  plate([[0,.11],[1.23,.11],[1.38,.03],[1.23,-.14],[.52,-.12],[.08,-.27],[0,-.24]], .22, receiver);
  plate([[.55,-.08],[.78,-.08],[.69,-.39],[.52,-.36]], .15, dark);
  plate([[.95,-.12],[1.14,-.12],[1.22,-.48],[1,-.52]], .16, dark);
  plate([[1,-.42],[1.2,-.39],[1.22,-.48],[1,-.52]], .17, brass);
  tube(.08, 2.83, .065, dark);
  tube(1.24, 1.95, .125, dark);
  for (let i = 0; i < 6; i++) ring(1.32 + .11 * i, .124, .014, receiver);
  tube(1.94, 2.04, .115, brass);
  tube(2.5, 2.83, .095, receiver);
  ring(2.76, .095, .019, brass);
  tube(.48, 1.08, .089, dark, .18);
  tube(.9, 1.12, .109, brass, .18);
  tube(.46, .48, .075, glow(0xff9a1b, 0xb45d10, 1), .18);
  const muzzle = new THREE.Object3D();
  muzzle.position.y = 2.86;
  group.add(muzzle);
  group.userData.muzzle = muzzle;
  return group;
}

// Build a shared set of meshes on first use. Instances share geometry and
// materials, including the one strapped to the pack when the gun is stowed.
const launchers = new Map();
export function setLauncherModel(root, kind) {
  if (root.userData.kind === kind) return;
  if (!launchers.has(kind)) launchers.set(kind, buildLauncher(kind));
  root.userData.kind = kind;
  root.clear();
  root.add(launchers.get(kind).clone());
  root.userData.muzzle = root.getObjectByName("Rocket muzzle");
}

function buildLauncher(kind) {
  const { group, plate, tube, ring, add } = toolkit(true);
  const dark = metal(0x201f20), steel = metal(0x655f56), bore = metal(0x090807, .92, .05);
  const heavy = kind === "hammer";
  const lamp = heavy ? glow(0xff4628, 0xff1705, 1.8) : glow(0x7de9ff, 0x0fcfff, 1.6);
  group.name = heavy ? "Harkonnen Hammer" : "Fremen Lance";
  // Shoulder rest, trigger grip and support rail align with the two arm grips.
  plate([[-.29,-.14],[.42,-.14],[.32,-.35],[-.28,-.33]], .34, dark);
  plate([[.57,-.14],[.85,-.14],[.75,-.56],[.54,-.56]], .17, dark);
  plate([[1.07,-.12],[1.79,-.12],[1.72,-.34],[1.18,-.34]], .22, steel);
  if (heavy) {
    // Black faceted mantlet, recessed red vents and a boxy targeting optic.
    const armor = metal(0x343638, .34, .68), edge = metal(0x797679);
    plate([[-.95,-.18],[-.95,.18],[-.65,.32],[.69,.32],[1,.18],[1,-.19],[.85,-.28],[-.71,-.28]], .61, armor);
    tube(-1.16, -.93, .34, steel, 0, 0, .29);
    tube(-1.18, -1.16, .27, bore);
    ring(-1.17, .28, .027, lamp);
    tube(.94, 2.31, .248, dark);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const y = -.68 + i * .18;
        plate([[y,-.12],[y+.08,-.12],[y+.17,.15],[y+.09,.15]], .025, i === 0 ? lamp : bore, { side: .31 * side, bevel: .005 });
      }
      add(new THREE.BoxGeometry(.16, .74, .13), armor, 1.55, 0, side * .26);
    }
    plate([[.17,.25],[.82,.25],[.68,.56],[.21,.56]], .34, dark);
    add(new THREE.BoxGeometry(.12, .03, .23), lamp, .17, .42);
    for (const y of [1.05, 1.86, 2.1]) tube(y, y+.11, .292, armor);
    tube(2.2, 2.42, .32, edge);
    tube(2.42, 2.45, .26, bore);
    ring(2.45, .22, .025, lamp);
  } else {
    // Slim sandstone tube, flared rear bell and diagonal cloth bindings.
    const sand = metal(0xc09861, .75, .25), brass = metal(0xe2ac55);
    const cloth = new THREE.MeshStandardMaterial({ color: 0x724c35, roughness: 1 });
    tube(-1, 2.3, .192, sand);
    tube(-1.17, -.79, .314, brass, 0, 0, .195);
    tube(-1.2, -1.17, .268, bore);
    ring(-1.19, .253, .019, lamp);
    for (const start of [-.7, 1.13]) {
      tube(start, start+.64, .206, cloth);
      add(new THREE.TubeGeometry(new Helix(start, start+.63, .21, 5, 0), 72, .022, 5), sand);
    }
    for (const y of [-.74, -.02, .78, 1.08, 1.78, 2.18]) ring(y, .195, .026, brass);
    tube(.19, .77, .109, dark, .27);
    tube(.15, .22, .127, brass, .27);
    tube(.13, .15, .091, lamp, .27);
    tube(2.19, 2.42, .211, steel, 0, 0, .252);
    tube(2.42, 2.44, .206, bore);
    ring(2.44, .212, .027, brass);
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.y = 2.49;
  muzzle.name = "Rocket muzzle";
  group.add(muzzle);
  return group;
}
