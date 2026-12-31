// Both weapons use +Y along the firing rail, +X up. Keep the hand
// sockets and launch point fixed as the two sprung carriages move.
import * as THREE from "three";
import { toolkit, metal, glow } from "./weapon-parts.js";

const models = new Map();

export function setLauncherModel(root, kind) {
  if (root.userData.kind === kind) return;
  if (!models.has(kind)) models.set(kind, buildLauncher(kind));
  root.clear();
  const model = models.get(kind).clone();
  root.add(model);
  root.userData.kind = kind;
  root.userData.muzzle = model.getObjectByName("Rocket muzzle");
  root.userData.carriages = [model.getObjectByName("Port"), model.getObjectByName("Starboard")];
}

export function cycleLauncher(root, recoil) {
  const { carriages, kind } = root.userData;
  if (!carriages) return;
  const heavy = kind === "hammer";
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? -1 : 1;
    const rail = carriages[i];
    rail.position.y = -(heavy ? .31 : .18) * recoil;
    rail.position.z = side * (heavy ? .12 : .05) * recoil;
    rail.rotation.x = side * (heavy ? .02 : .11) * recoil;
  }
}

function buildLauncher(kind) {
  const { group, plate } = toolkit(true);
  const heavy = kind === "hammer";
  group.name = heavy ? "Harkonnen Hammer" : "Fremen Lance";
  const graphite = metal(0x222128, .54, .34);
  const latch = metal(heavy ? 0x817d77 : 0xd3a052, .42, .44);
  const casing = metal(heavy ? 0x3c424b : 0xf2d8a1, .53, .29);
  const signal = heavy ? glow(0xff7142, 0xff1905, 2) : glow(0xbaf9ff, 0x00ceff, 2);
  // Padded shoulder, grip and hand stop.
  plate([[-.28,-.12],[.54,-.12],[.34,-.28],[-.21,-.34]], .32, graphite);
  plate([[.57,-.1],[.84,-.1],[.76,-.56],[.54,-.54]], .17, graphite);
  plate([[1.07,-.12],[1.79,-.12],[1.72,-.34],[1.18,-.34]], .22, graphite);
  plate([[-.4,-.14],[-.28,.17],[.45,.26],[1.01,.13],[1.86,.07],[2.08,-.15],[.28,-.22]], .37, latch);
  plate([[-.48,-.12],[-.46,.13],[-.19,.24],[.27,.22],[.59,.11],[.14,-.19]], .43, graphite);
  // A bright bar on the sloping butt stays readable from the chase camera.
  plate([[-.5,-.065],[-.485,.08],[-.44,.085],[-.45,-.065]], .29, signal, { bevel: .008 });
  for (const side of [-1,1]) {
    const rail = toolkit(true);
    rail.group.name = side === -1 ? "Port" : "Starboard";
    group.add(rail.group);
    const panel = (points, depth, material, offset) =>
      rail.plate(points, depth, material, { side: side * offset, bevel: .012 });
    if (heavy) {
      // Box magazines with clipped corners, independent recoil slides,
      // stacked red vents on the rear and a deep central sight channel.
      panel([[-.48,-.13],[-.48,.33],[-.26,.54],[1.32,.54],[1.67,.34],[2.28,.25],[2.44,-.04],[2.28,-.22],[.14,-.22]], .39, graphite, .3);
      panel([[-.34,.34],[-.14,.59],[1.12,.59],[1.51,.36],[1.29,.21],[.08,.21]], .45, casing, .31);
      panel([[.07,-.16],[.38,.14],[1.18,.14],[1.5,-.13],[1.4,-.2]], .44, casing, .31);
      panel([[1.48,.12],[1.82,.34],[2.4,.27],[2.49,-.11],[2.33,-.2],[1.81,-.19]], .46, latch, .31);
      panel([[1.95,.26],[2.09,.25],[2.26,-.16],[2.12,-.16]], .48, graphite, .31);
      for (let i = 0; i < 3; i++) {
        const x = i * .126;
        panel([[-.51,x-.065],[-.51,x+.01],[-.47,x+.01],[-.47,x-.065]], .29, signal, .3);
      }
      // Light-catching bevels and inset diagonal cooling slots.
      for (let i = 0; i < 3; i++) {
        const y = .32 + i * .22;
        panel([[y,.27],[y+.09,.27],[y+.23,.54],[y+.14,.54]], .02, graphite, .536);
      }
      panel([[-.19,.37],[-.11,.54],[.18,.54],[.09,.37]], .02, latch, .536);
      panel([[.32,.16],[1.43,.16],[1.54,.21],[.38,.21]], .41, signal, .31);
    } else {
      // Forked ivory limbs flare out to either side of an exposed dart.
      // Splay the fins to keep the fork visible from behind.
      panel([[.36,-.12],[.81,.17],[1.87,.33],[2.48,.2],[2.06,.05],[1.04,-.09]], .14, graphite, .235);
      panel([[.51,.01],[1.02,.26],[1.74,.43],[2.47,.23],[1.78,.24],[1.02,.13]], .16, casing, .24);
      panel([[.58,.03],[1.57,.22],[2.39,.19],[1.53,.12]], .17, signal, .238);
      const fin = (points, height, material) => {
        const mesh = rail.plate(points, height, material, { bevel: .014 });
        mesh.rotation.y = -side * 1.02;
        mesh.position.z = side * .125;
      };
      fin([[.47,.04],[.85,.17],[1.15,.65],[1.94,1.03],[1.33,.83],[.87,.5]], .105, casing);
      fin([[.65,.31],[1.04,.69],[1.87,1.03],[1.05,.79]], .074, latch);
      fin([[.66,.28],[1.05,.59],[1.73,.94],[1.1,.72]], .118, signal);
      panel([[-.31,.08],[.08,.32],[.54,.27],[.79,.06],[.03,-.11]], .1, casing, .209);
    }
  }
  if (heavy) {
    plate([[-.12,.14],[.86,.15],[.56,.48],[.02,.48]], .105, latch);
  } else {
    plate([[-.15,.22],[.17,.46],[.69,.4],[1.13,.21],[.31,.16]], .15, graphite);
    plate([[-.08,.25],[.15,.41],[.52,.37],[.38,.25]], .16, signal);
    plate([[1.31,.065],[1.8,.16],[2.43,0],[1.77,-.105]], .12, latch);
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.y = 2.49;
  muzzle.name = "Rocket muzzle";
  group.add(muzzle);
  return group;
}
