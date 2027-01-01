// A hidden sietch: a lantern-lit hall behind a rock door, a back stair, a lookout,
// quarters and a water cache. Local +Z faces out of the Wall.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { DOORS, LOWER, rampY } from "./sietch-site.js";
import { addSietchRooms } from "./sietch-rooms.js";

// Reuse the terrain noise for grain. Bake pools of lamplight in local
// coordinates so they don't add a pass or per-light cost to the desert.
const MAX_LAMPS = 40;
function stoneMaterial(noise, lamps, open) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.89 });
  const list = Array.from({ length: MAX_LAMPS }, (_, i) => lamps[i] || new THREE.Vector3(0, -1e5, 0));
  material.onBeforeCompile = shader => {
    shader.uniforms.uStoneNoise = noise;
    shader.uniforms.uLamps = { value: list };
    shader.uniforms.uOpen = open;
    shader.vertexShader = 'varying vec3 sietchPos;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n sietchPos = transformed;');
    shader.fragmentShader = `varying vec3 sietchPos;
      uniform sampler2D uStoneNoise;
      uniform vec3 uLamps[${MAX_LAMPS}];
      uniform vec2 uOpen;
      float pool(vec3 d) { return 1.0 / (1.0 + 0.32 * dot(d,d)); }
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec3 p = sietchPos;
      vec2 uv = vec2(p.x + p.z * 0.76, p.y - p.z * 0.27 + p.x * 0.13);
      float grit = texture2D(uStoneNoise, uv * 0.37).r;
      float stratum = texture2D(uStoneNoise, vec2(uv.x * 0.006, p.y * 0.052 + uv.y * 0.007)).r;
      diffuseColor.rgb *= 0.54 + 0.32 * grit + 0.37 * stratum + 0.27 * texture2D(uStoneNoise, uv * 0.05).r;
    `).replace('#include <opaque_fragment>', `
      // Daylight reaches in only through an open door, and a little through the lookout slit.
      float lowerSide = step(24.0, p.x) * step(p.x, 44.0) * step(0.0, p.z);
      float daylight = smoothstep(-8.0, 2.5, p.z - 48.0 * lowerSide) * mix(uOpen.x, uOpen.y, lowerSide)
        * step(-12.5, p.x);
      daylight = max(daylight, 0.3 * step(p.x, -13.0) * smoothstep(-9.0, -1.0, p.z) * step(10.0, p.y));
      float lamps = pool(vec3(p.x, p.y - 4.0, p.z + 29.0));
      for (int i = 0; i < ${MAX_LAMPS}; i++) lamps += pool(p - uLamps[i]);
      outgoingLight = mix(diffuseColor.rgb * vec3(0.051,0.058,0.082), outgoingLight, daylight);
      vec3 n = inverseTransformDirection(normal,viewMatrix);
      float relief = 0.76 + 0.24 * dot(n,normalize(vec3(0.5,1.0,0.25)));
      outgoingLight += diffuseColor.rgb * vec3(3.3, 1.53, 0.47) * lamps * relief;
      #include <opaque_fragment>
    `);
  };
  return material;
}

export function buildSietch(noise, open) {
  const model = new THREE.Group();
  model.name = "Shield Wall sietch";
  const solid = [], lit = [], masonry = [], lamps = [];
  const stone = 0x886f5a, sand = 0xb8a180, umber = 0x523f33, iron = 0x312827;
  const brass = 0xc8924d, indigo = 0x244654, coal = 0x1e1816, rust = 0x743425;
  const sides = [-1, 1];
  const pi = Math.PI;
  function shape(g, color, x, y, z, glow = false) {
    if (g.index) g = g.toNonIndexed();
    g.translate(x, y, z);
    const c = new THREE.Color(color);
    if (glow) c.multiplyScalar(4);
    const attr = new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3);
    for (let i = 0; i < attr.count; i++) attr.setXYZ(i, c.r, c.g, c.b);
    g.setAttribute('color', attr);
    g.deleteAttribute('uv');
    (glow ? lit : masonry).push(g);
    return g;
  }
  function box(x,y,z,w,h,d,color,block = false, glow = false) {
    const g = shape(new THREE.BoxGeometry(w,h,d), color, x,y,z, glow);
    if (block) solid.push(g);
    return g;
  }
  function drum(x,y,z,r,h,color,glow = false,top = r) {
    return shape(new THREE.CylinderGeometry(top,r,h,16), color, x,y,z, glow);
  }
  function lamp(x,y,z) {
    lamps.push(new THREE.Vector3(x,y,z));
    drum(x,y,z,0.29,1.1,0xffa345,true);
    for (const side of sides) {
      drum(x,y + side * 0.61,z,0.42,0.18,iron);
      drum(x,y + side * 0.76,z,0.29,0.13,brass);
      box(x + side * 0.25,y,z + 0.17,0.055,1.16,0.06,iron);
    }
    drum(x,y,z,0.315,0.065,iron);
  }
  // Concentric, chamfered arches with a short flat lintel.
  function arch(x,y,z,width,high,thick,depth,color,glow = false) {
    const r = width / 2;
    const path = [[-r,0],[-r,high-r*0.6],[-r*0.45,high],[r*0.45,high],[r,high-r*0.6],[r,0]];
    for (let i=1;i<path.length;i++) {
      const [ax,ay] = path[i-1], [bx,by] = path[i];
      const g = new THREE.BoxGeometry(Math.hypot(bx-ax,by-ay)+thick*0.4,thick,depth);
      g.rotateZ(Math.atan2(by-ay,bx-ax));
      shape(g,color,x+(ax+bx)/2,y+(ay+by)/2,z,glow);
    }
  }

  // Main vault. The floor is sampled by the controller, leaving the
  // collision mesh for vertical faces, lintels and the underside of rock.
  box(0,-0.19,-16,24,0.42,36,stone);
  box(0,16.4,-16.5,26,2,35,umber,true);
  box(0,8,-34,25,16.5,1.5,stone,true);
  // The left wall, with the doorway to the lookout stair near the back.
  box(-12,8,-14.25,1,16.5,30.5,stone,true);
  box(-12,8,-32.9,1,16.5,0.8,stone,true);
  box(-12,11.25,-31,1,10,3,stone,true);
  box(12,8,-9.5,1,16.5,21.5,stone,true);
  box(12,8,-33,1,16.5,2.5,stone,true);
  for (const side of sides) {
    const x = side*10.65;
    box(x,8,-1.3,9.4,16.5,4.8,stone,true);
    // Nothing shows outside. The front is filled in around a cleft just wide enough to walk.
    const gap = DOORS[0].half;
    box(side*(gap+5.95)/2,5.5,-2.1,5.95-gap,11,3.2,stone,true);
    box(side*(gap+0.55),4,-2.4,1.1,8,2.6,umber,true);
    lamp(side*5.2,4.4,-4.6);
    // Jambs of the cleft through the rock face, leaning back with it so none of them shows.
    const jamb = new THREE.BoxGeometry(1.4,7.4,3.1);
    const jp = jamb.attributes.position;
    for (let i=0;i<jp.count;i++) if (jp.getZ(i) > 0) jp.setZ(i,1.0 - 0.12*(jp.getY(i)+3.7));
    solid.push(shape(jamb,umber,side*(gap+0.7),3.7,1.9));
    for (const z of [-7,-17,-27]) {
      if (side > 0 && z === -27) continue;
      solid.push(drum(side*9.2,1.76,z,0.64,3.6,iron,false,0.23));
      lamp(side*9.2,4.5,z);
    }
  }
  box(0,14.2,-1.4,30,6.4,5.2,stone,true);
  box(0,18.8,-1.8,31,3.9,5.2,umber,true);
  // Over the cleft: the lintel inside and the rock above the door.
  box(0,8.9,-2.1,2*DOORS[0].half,4.2,3.2,stone,true);
  box(0,8.4,0.7,2*DOORS[0].half+2.8,3.2,2.2,umber,true);
  box(0,-0.23,1.0,2*DOORS[0].half+0.6,0.42,3,stone);
  arch(0,0,-3.9,5.4,7.6,0.5,0.5,brass);
  for (const z of [-6,-16,-31]) {
    arch(0,0,z,21.8,15.1,1.5,1.85,umber);
    arch(0,0,z+0.94,21.7,15,0.22,0.1,sand);
  }
  // A diamond inset marks the way back up from the lower passage.
  function seal(x,y,z,r) {
    for (const [size,thick,col] of [[1,0.24,iron],[0.86,0.11,brass],[0.5,0.075,0xffbd59]]) {
      const g = new THREE.TorusGeometry(r*size,thick,6,4).scale(0.72,1,1);
      shape(g,col,x,y,z,size===0.5);
    }
  }
  seal(0,9.2,-3.82,0.9);
  // Bedding, sealed water jars and indigo hangings on the sheltered side.
  function jar(x,z,r) {
    const profile = [[0,0],[0.68,0],[0.94,0.42],[1,1.03],[0.86,1.61],
      [0.45,1.98],[0.45,2.28],[0.56,2.31],[0.56,2.48],[0.36,2.48],[0.36,2.31]];
    const points = profile.map(([u,v]) => new THREE.Vector2(u*r,v*r));
    solid.push(shape(new THREE.LatheGeometry(points,16),0xb86d41,x,0,z));
    drum(x,2.4*r,z,0.4*r,0.22*r,iron);
    drum(x,1.52*r,z,0.93*r,0.14*r,indigo);
    drum(x,1.36*r,z,0.97*r,0.07*r,brass);
  }
  for (const z of [-11.9,-22.1]) {
    box(-9.76,0.57,z,3.6,1.16,7.4,umber,true);
    box(-9.85,1.25,z,3.31,0.31,6.9,indigo);
    for (const dz of [-2.4,1.2,2.1]) {
      const roll = new THREE.CylinderGeometry(0.44,0.44,2.67,12).rotateZ(pi/2);
      shape(roll,dz === 1.2 ? rust : sand,-9.7,1.78,z+dz);
    }
    // Folded cloth with a woven border and a pointed hem.
    const cloth = new THREE.PlaneGeometry(5.6,8,32,24);
    const p = cloth.attributes.position;
    for (let i=0;i<p.count;i++) {
      const a = p.getX(i), b = p.getY(i);
      p.setXYZ(i,0.18*Math.cos(a*5)+0.17*Math.sin(b*0.61),b+Math.abs(a)*0.31,a);
    }
    cloth.computeVertexNormals();
    shape(cloth.rotateY(pi),indigo,-11.04,7.85,z);
    for (const dz of [-2.6,2.6]) box(-10.7,8.6,z+dz,0.10,7.96,0.12,brass);
  }
  jar(6.6,-31.6,1.05);
  jar(8.2,-30.9,0.64);
  jar(9.1,-10.4,0.85);
  jar(9.85,-12.1,1.1);
  jar(8.51,-13.44,0.66);
  // Inner doors set into the far wall, and woven runners leading to them.
  box(0,5.3,-32.9,11,10.6,0.86,iron,true);
  arch(0,0,-32.15,12.8,12.3,1.6,1.1,umber);
  arch(0,0,-31.5,11.55,11.8,0.27,0.3,brass);
  for (const side of sides) {
    box(side*2.55,5.1,-32.36,4.98,10,0.3,indigo);
    for (let i=1;i<6;i++) box(side*i*0.87,5.1,-32.15,0.085,10,0.08,brass);
    box(side*0.14,4.98,-32.1,0.08,9.95,0.08,0xffaf4a,false,true);
  }
  seal(0,5.4,-31.84,3.45);
  box(0,0.055,-16,6.5,0.06,31,rust);
  for (const side of sides) {
    box(side*2.7,0.095,-16,0.76,0.05,31,indigo);
    for (const edge of [2.25,3.08]) box(side*edge,0.12,-16,0.12,0.042,31,sand);
    for (let i=0;i<22;i++) {
      const g = new THREE.BoxGeometry(0.43,0.04,0.43).rotateY(pi/4);
      shape(g,brass,side*2.7,0.14,-1.5-i*1.38);
    }
  }

  // Low gallery behind the right wall, then down the long inclined cut.
  box(26,-0.2,-26,28,0.44,12,stone);
  for (const side of sides) {
    box(11.24,5.5,-26+side*5,1.2,11,1.25,umber,true);
    box(10.55,4.4,-26+side*5,0.19,5.6,0.28,brass);
    box(10.53,8.8,-26+side*5,0.24,1.8,0.18,0xffae57,false,true);
    box(21,0.066,-26+side*1.7,19,0.092,0.13,brass);
  }
  box(11.3,11,-26,1.8,1.7,11,umber,true);
  box(25.6,12.5,-26,28.8,1.4,12,umber,true);
  box(12,14,-26,1.6,5.2,12.5,stone,true);
  box(34,13,-20,12,2.7,1,umber,true);
  box(26,6,-32,28,12,1,stone,true);
  box(20,6,-20,16,12,1,stone,true);
  // The far end of the gallery opens on the passage to the quarters.
  for (const side of sides) box(40,6,-26+side*4,1,12,4,stone,true);
  box(40,9.25,-26,1,5.5,4,stone,true);
  // Wall lanterns leave the length of the passage clear.
  box(22,4,-31.35,1.6,4.2,0.5,umber);
  lamp(22,4,-30.92);
  function rampBox(x,y,w,h,color,block = false) {
    const g = new THREE.BoxGeometry(w,h,64);
    const pos = g.attributes.position;
    for (let i=0;i<pos.count;i++) pos.setY(i,pos.getY(i)+rampY(pos.getZ(i)+12));
    g.computeVertexNormals();
    const slab = shape(g,color,x,y,12);
    if (block) solid.push(slab);
  }
  rampBox(34,-0.19,12,0.42,stone);
  rampBox(34,13.8,13,1.5,umber,true);
  for (const side of sides) rampBox(34+side*6,6.5,1,13.5,stone,true);
  for (let k=0;k<96;k++) {
    const z = -20 + (k+0.5)*64/96;
    box(34,rampY(z)-0.31,z,11.4,0.96,0.67,k%3 ? stone : 0x88664e);
    if (k % 3 === 0) box(34,rampY(z)+0.11,z+0.34,10.5,0.08,0.03,brass);
  }
  for (let z=-15;z<46;z+=10) {
    const y = rampY(z);
    arch(34,y-1.7,z,10.6,12.4,0.9,1.4,umber);
    lamp(29.2,y+4.5,z);
  }
  const { x, z, drop } = LOWER;
  box(x,-drop-0.18,z-4.2,12,0.4,4,stone);
  box(x,-drop-0.21,z-1.6,2*DOORS[1].half+0.6,0.42,1.6,stone);
  box(x,14.5-drop,z-6,14,4.4,4,umber,true);
  for (const side of sides) {
    const gap = DOORS[1].half;
    box(x+side*(gap+6.5)/2,6-drop,z-4.5,6.5-gap,13,2,stone,true);
    const jamb = new THREE.BoxGeometry(1.4,7.4,2.1);
    const jp = jamb.attributes.position;
    for (let i=0;i<jp.count;i++) if (jp.getZ(i) > 0) jp.setZ(i,0.95 - 0.2*(jp.getY(i)+3.7));
    solid.push(shape(jamb,umber,x+side*(gap+0.7),3.7-drop,z-1.35));
  }
  box(x,8.4-drop,z-3.45,2*DOORS[1].half+2.8,3.2,2.1,umber,true);
  arch(x,-drop,z-5.8,5.4,7.6,0.5,0.5,brass);
  seal(x,9.2-drop,z-5.7,0.9);
  lamp(x-4.6,4.5-drop,z-7.5);

  // Small stone cairns pick out the two handholds when seen from below.
  for (const [u,y,v] of [[x+4.4,-drop,62.4],[x-4.3,-drop-50,76.6]]) {
    for (let i=0;i<4;i++) {
      const rock = new THREE.DodecahedronGeometry(1,0).scale(1.2-i*0.2,0.42,0.8-i*0.12);
      shape(rock.rotateY(1.3*i),i===2 ? sand : umber,u+Math.sin(i)*0.2,y+0.24+i*0.56,v);
    }
  }

  const extras = addSietchRooms({ box, drum, lamp, arch, jar, shape, solid,
    colors: { stone, sand, umber, iron, brass, indigo, coal, rust } });

  // The two door seals: rough slabs the colour of the wall, slid aside by hand.
  const doors = DOORS.map((door, index) => {
    const slab = new THREE.BoxGeometry(2 * door.half + 2.2, door.height + 1.6, 0.9, 9, 12, 1);
    const sp = slab.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      const a = sp.getX(i), b = sp.getY(i);
      const bump = 0.22 * Math.sin(a * 2.1 + index) * Math.cos(b * 1.7) + 0.16 * Math.sin(a * 5.3 + b * 3.1);
      if (sp.getZ(i) > 0) sp.setZ(i, sp.getZ(i) + bump);
    }
    slab.computeVertexNormals();
    const tint = new THREE.Color(0x6f5a45);
    const colour = new Float32Array(sp.count * 3);
    for (let i = 0; i < sp.count; i++) {
      const shade = 0.82 + 0.3 * Math.abs(Math.sin(sp.getY(i) * 1.9 + sp.getX(i) * 0.4));
      colour.set([tint.r * shade, tint.g * shade, tint.b * shade], i * 3);
    }
    slab.setAttribute('color', new THREE.BufferAttribute(colour, 3));
    const mesh = new THREE.Mesh(slab, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
    mesh.name = "Sietch door seal";
    mesh.position.set(door.u, door.y + door.height / 2 + 0.3, door.v);
    model.add(mesh);
    return { ...door, mesh, open: 0, target: 0 };
  });

  model.add(new THREE.Mesh(mergeGeometries(masonry),stoneMaterial(noise, lamps, open)));
  model.add(new THREE.Mesh(mergeGeometries(lit),new THREE.MeshBasicMaterial({vertexColors:true})));
  for (const extra of extras) model.add(extra);
  const collider = new THREE.Mesh(mergeGeometries(solid));
  collider.rotation.y = model.rotation.y = pi/2;
  return {model,collider,doors,open};
}
