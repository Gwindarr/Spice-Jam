// Solo settlements. The drawing and collision batches use the same local frame.
// Local +Z faces out of the hall. The machinery outside is a separate damageable hull.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const safra = { name: "Sietch Safra", x: -1150, z: -2300, y: 50, radius: 62, home: true };
export const watch = { name: "West Watch", x: -780, z: -2250, y: 28, radius: 34 };
export const well = { name: "East Well", x: 365, z: -2210, y: 29, radius: 34 };
export const cut = { name: "Spice cut", x: -145, z: -2160, y: 18, radius: 32, sand: true };
export const sites = [safra, watch, well, cut];
export const safraPad = { id: "fremen-safra", model: "dragonfly", x: safra.x + 36, z: safra.z - 4, yaw: Math.PI / 2 };

const rock = 0xa36a46, trim = 0xd7aa74, dark = 0x48362e, cloth = 0x3c5864;
const lamp = 0xffb34a, water = 0x64acb1;

// Bake stone, fabric and practical lights into a handful of draws per site.
function batch() {
  const group = new THREE.Group();
  const sets = [[], [], []], solid = [];
  function add(geo, tint, x, y, z, block, angle = 0, roll = 0, layer = 0) {
    geo.rotateZ(roll).rotateY(angle).translate(x, y, z);
    const shape = geo.index ? geo.toNonIndexed() : geo;
    shape.deleteAttribute("uv");
    if (block) solid.push(shape);
    const rgb = new THREE.Color(tint), count = shape.attributes.position.count;
    const color = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    for (let i = 0; i < count; i++) color.setXYZ(i, rgb.r, rgb.g, rgb.b);
    shape.setAttribute("color", color);
    sets[layer].push(shape);
  }
  const box = (x,y,z,w,h,d,color,block = false,yaw = 0,roll = 0,layer = 0) =>
    add(new THREE.BoxGeometry(w,h,d),color,x,y,z,block,yaw,roll,layer);
  const drum = (x,y,z,r,h,color,block = false,top = r,layer = 0) =>
    add(new THREE.CylinderGeometry(top,r,h,12,1,false),color,x,y,z,block,0,0,layer);
  function finish(name) {
    group.name = name;
    const hullMeshes = [];
    sets.forEach((pieces, layer) => {
      if (!pieces.length) return;
      const mat = layer === 1 ? new THREE.MeshBasicMaterial({ vertexColors: true })
        : new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: layer ? .35 : .87, metalness: layer ? .32 : 0 });
      const mesh = new THREE.Mesh(mergeGeometries(pieces), mat);
      mesh.castShadow = layer !== 1;
      mesh.receiveShadow = true;
      if (layer === 1) mesh.name = "Lights";
      group.add(mesh);
      hullMeshes.push(mesh);
    });
    return { group, hullMeshes, collider: solid.length ? new THREE.Mesh(mergeGeometries(solid)) : null };
  }
  return { box, drum, add, finish };
}

function shelter(site) {
  const { box, drum, add, finish } = batch();
  const large = site.home, half = large ? 13 : 8, rear = large ? -35 : -17;
  const ceiling = large ? 15 : 11;
  const random = GameWorld.mulberry32(large ? 867 : site === well ? 145 : 267);
  // The outer spurs are stacked tilted strata with occasional dark seams.
  function spur(x,z,r,height) {
    let y = -4;
    while (y < height) {
      const h = 1.8 + random() * 4.6;
      const width = r * (1 - .31 * Math.max(0,y) / height) * (.87 + random() * .16);
      const tint = new THREE.Color(rock).multiplyScalar(.62 + random() * .54);
      const geo = new THREE.CylinderGeometry(width * (.82 + .24 * random()), width, h + .8, 8);
      geo.scale(1, 1, .87);
      add(geo, tint, x + random() * 1.2, y + h * .5, z, true, .28 + random() * .24, .045);
      y += h;
    }
  }
  box(0,ceiling / 2,rear,half * 2 + 7,ceiling,3,rock,true);
  box(0,ceiling + 2,rear / 2,half * 2 + 8,4,-rear + 10,rock,true);
  for (let i = -1; i <= 1; i++) spur(i * (half - 1),rear - 6,large ? 16 : 10,ceiling + 11 + random() * 13);
  for (const side of [-1,1]) {
    if (large) {
      // Two side galleries join the communal hall under a continuous stone cap.
      box(side * 32,7,-17,3,16,28,rock,true);
      box(side * 23,14,-17,20,4,28,rock,true);
      for (const z of [-30,-4]) box(side * 23,7,z,20,15,2,rock,true);
      for (const z of [-28,-17,-6]) box(side * 14,7,z,3,15,3,rock,true);
      for (const z of [-27,-15,-3]) spur(side * 37,z,10,19 + random() * 16);
      for (const z of [-28,-5]) {
        box(side * 23,5,z,14,.25,.4,lamp,false,0,0,1);
        box(side * 23,1,z,13,2,2.8,dark,true);
        for (const x of [18,22,26]) drum(side * x,2.6,z,.72,1.6,trim,false,.41);
      }
      // Water basin and a sheltered sleeping platform opposite.
      if (side === 1) {
        drum(23,.62,-17,5,1.24,dark,true);
        drum(23,1.24,-17,4.4,.08,water,false,4.4,2);
        for (let n = 1; n <= 3; n++) add(new THREE.TorusGeometry(n,.033,5,40).rotateX(Math.PI / 2),0x96d5d0,23,1.31,-17,false,0,0,1);
      } else {
        for (const z of [-23,-17,-11]) {
          box(-26,.6,z,7,1.2,3,cloth,true);
          box(-29,1.42,z,1.2,.55,2.65,trim);
        }
      }
    } else {
      box(side * 9,5.5,-8,3,12,20,rock,true);
      for (const z of [-14,-3]) spur(side * 14,z,7,15 + random() * 8);
    }
    spur(side * (half + 6),4,large ? 10 : 7,ceiling + 7 + random() * 12);
    if (large) spur(side * 29,12,10,21);
    // Repeating buttresses frame the view out, with inset amber light strips.
    for (let z = 2; z > rear; z -= 10) {
      const x = side * (half - 1.7);
      box(x,ceiling * .5,z,2.6,ceiling,2.8,0x805034,true);
      box(x,1,z,3.3,2,3.3,dark,true);
      box(x - side * 1.34,5,z,.15,4,.41,lamp,false,0,0,1);
      box(side * (half - 3.4),ceiling - 2.6,z,2.4,8,2.7,trim,false,0,side * .79);
      box(0,ceiling - .48,z,half * 2,1,2.8,dark);
    }
    // Woven banners, marked with the same split diamond at all three sites.
    const x = side * (half - 3), y = ceiling - 5;
    box(x,y,3.6,3.1,8,.12,cloth);
    box(x,y + 4,3.6,4,.22,.25,trim);
    for (const dir of [-1,1]) {
      box(x + dir * .48,y + .95,3.69,.16,2.3,.1,trim,false,0,dir * .45);
      box(x + dir * .48,y - .95,3.69,.16,2.3,.1,trim,false,0,-dir * .45);
    }
    for (const z of [-8,-12]) {
      drum(side * (half - 3),1.1,z,1.1,2.2,0x995936,true,.85);
      drum(side * (half - 3),2.3,z,.68,.2,trim);
    }
    // Wind traps on the roof.
    const h = site === watch ? 14 : 8;
    drum(side * 5,ceiling + h * .5,-6,1.5,h,trim,false,1.1);
    for (let j=0;j<4;j++) drum(side*5,ceiling+h+j*.6,-6,1.6,.36,dark);
    drum(side*5,ceiling+h+2.35,-6,1.8,.8,trim,false,.5);
  }
  box(0,.045,(rear+7)/2,half*1.15,.09,7-rear,0x774330);
  for (const side of [-1,1]) for (const r of [.45,.49]) box(side*half*r,.1,(rear+7)/2,.18,.04,7-rear,trim);
  for (let z=2; z>rear; z-=10) box(0,ceiling - 1.05,z,5,.12,.52,lamp,false,0,0,1);
  const {group, collider} = finish(site.name);
  for (const obj of [group, collider]) {
    obj.position.set(site.x,site.y,site.z);
    obj.rotation.y = large ? Math.PI / 2 : 0;
  }
  return {group, collider};
}

export function buildSettlements(scene) {
  const collision = new THREE.Group();
  const models = [];
  for (const site of [safra, watch, well]) {
    const { group, collider } = shelter(site);
    collision.add(collider);
    scene.add(group);
    models.push({site,group});
  }
  return { collision, models };
}

export function buildMachinery(site) {
  const {box, drum, finish} = batch();
  const harvester = site.sand;
  const steel = 0x524841, rust = 0xba7035;
  if (harvester) {
    // Paired crawler belts, a ribbed hopper and a broad comb at the sand line.
    box(0,0,0,13,6,27,rust);
    box(0,3,-3,11,3,17,steel);
    for (const s of [-1,1]) {
      box(s*7,-2.5,0,4,5.6,29,0x302e2a);
      for(let z=-14; z<=14; z+=2) box(s*7,-2.6,z,4.7,6,.65,steel);
      for(let z=-11; z<8; z+=3) box(s*5.7,3,z,.9,3,1.3,trim);
      // Recessed cab lights above the cutting drum and guards on each tread.
      box(s*4.2,2.05,13.14,1.35,.5,.35,lamp,false,0,0,1);
      box(s*7,-.55,14.63,3.9,1.15,.38,rust);
      for (let j=-1;j<=1;j++) box(s*7+j,-.55,14.86,.34,1.14,.1,trim,false,0,-.34);
      box(s*5.3,4,8,.38,2,10,trim);
      box(s*5.3,5.2,8,.42,.24,11,rust);
      for (let j=0;j<4;j++) box(s*5.3,5.8,3+j*3,.18,1.25,.18,steel);
      box(s*5.3,6.4,7.5,.21,.18,9.2,trim);
      drum(s*4.5,5,-10,1.1,7,dark);
    }
    box(0,3.5,10,10,4,6,rust);
    box(0,3.84,13.08,9,1.66,.21,0x65828b,false,0,0,2);
    for (let i=-2;i<=2;i++) box(2.17*i,3.84,13.22,.18,1.8,.2,steel);
    box(0,4.97,12,10.7,.35,4,trim);
    for (let i=-2;i<=2;i++) box(.9*i,2.12,13.11,.58,.7,.18,steel);
    box(0,-3.2,16,22,3,3,steel);
    for(let x=-10;x<=10;x+=2) box(x,-4.2,17.5,.7,2.5,2,trim);
    for(let j=0;j<5;j++) box(0,4.6,-9+3*j,8,.3,1.2,0x262423);
  } else {
    // Twin coolant towers and the exposed intake grille outside the outpost.
    box(0,-.5,0,7,3.5,11,steel);
    for (const s of [-1,1]) {
      drum(0,1.25,s*3,2.7,6.4,dark);
      for(let j=0;j<3;j++) drum(0,.8+j*1.3,s*3,2.78,.4,rust);
      drum(0,4.55,s*3,2.86,.45,trim);
      drum(0,4.85,s*3,1.84,.22,lamp,false,1.84,1);
      drum(0,3.9,s*3,2.74,.16,lamp,false,2.74,1);
      for (let i=0;i<8;i++) box(s*3.6,-.4,i*1.15-4,.28,1.75,.5,trim);
    }
  }
  return finish(harvester ? "Spice harvester" : site.name + " generators");
}

// Leave low, walkable debris when weapons knock out a site.
export function buildWreck(site) {
  const {box, drum, finish} = batch();
  const r = site.sand ? 9 : 4;
  const random = GameWorld.mulberry32(405);
  for (const side of [-1,1]) {
    drum(0,.08,side * .68*r,r,.35,0x34241c,false,.94*r);
    for (let j=0;j<12;j++) {
      const a = random()*Math.PI*2;
      const d = random()*r;
      box(Math.cos(a)*d,.21,side*.68*r+Math.sin(a)*d,.7+random(),.34,1+random()*r*.55,
        j%3 ? 0x252120 : 0x62412d,false,a,random()-.5);
    }
  }
  return finish("Scorched machinery").group;
}
