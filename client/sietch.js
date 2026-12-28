// A lantern-lit hall and its back stair. Local +Z faces out of the Wall.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { LOWER, rampY } from "./sietch-site.js";

// Reuse the terrain noise for grain. Bake pools of lamplight in local
// coordinates so they don't add a pass or per-light cost to the desert.
function stoneMaterial(noise) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.89 });
  material.onBeforeCompile = shader => {
    shader.uniforms.uStoneNoise = noise;
    shader.vertexShader = 'varying vec3 sietchPos;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n sietchPos = transformed;');
    shader.fragmentShader = `varying vec3 sietchPos;
      uniform sampler2D uStoneNoise;
      float pool(vec3 d) { return 1.0 / (1.0 + 0.32 * dot(d,d)); }
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec3 p = sietchPos;
      vec2 uv = vec2(p.x + p.z * 0.76, p.y - p.z * 0.27 + p.x * 0.13);
      float grit = texture2D(uStoneNoise, uv * 0.37).r;
      float stratum = texture2D(uStoneNoise, vec2(uv.x * 0.006, p.y * 0.052 + uv.y * 0.007)).r;
      diffuseColor.rgb *= 0.54 + 0.32 * grit + 0.37 * stratum + 0.27 * texture2D(uStoneNoise, uv * 0.05).r;
    `).replace('#include <opaque_fragment>', `
      float doorway = p.x > 24.0 ? 48.0 : 0.0;
      float daylight = smoothstep(-8.0, 2.5, p.z - doorway);
      float lamps = pool(vec3(abs(p.x) - 7.6, p.y - 4.2, p.z - 2.6))
        + pool(vec3(abs(p.x) - 9.2, p.y - 4.5, mod(p.z + 2.0, 10.0) - 5.0)) * step(-32.0,p.z) * step(p.z,-3.0)
        + pool(vec3(p.x, p.y - 4.0, p.z + 29.0))
        + pool(vec3(p.x - 22.0, p.y - 4.0, p.z + 30.92));
      float stepZ = clamp(floor((p.z + 20.0) / 10.0) * 10.0 - 15.0, -15.0, 45.0);
      lamps += pool(vec3(p.x - 29.2, p.y + 1.3125 * min(64.0, stepZ + 20.0) - 4.5, p.z - stepZ));
      outgoingLight = mix(diffuseColor.rgb * vec3(0.051,0.058,0.082), outgoingLight, daylight);
      vec3 n = inverseTransformDirection(normal,viewMatrix);
      float relief = 0.76 + 0.24 * dot(n,normalize(vec3(0.5,1.0,0.25)));
      outgoingLight += diffuseColor.rgb * vec3(3.3, 1.53, 0.47) * lamps * relief;
      #include <opaque_fragment>
    `);
  };
  return material;
}

export function buildSietch(noise) {
  const model = new THREE.Group();
  model.name = "Shield Wall sietch";
  const solid = [], lit = [], masonry = [];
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
  box(-12,8,-16,1,16.5,34,stone,true);
  box(12,8,-9.5,1,16.5,21.5,stone,true);
  box(12,8,-33,1,16.5,2.5,stone,true);
  for (const side of sides) {
    const x = side*10.65;
    box(x,8,-1.3,9.4,16.5,4.8,stone,true);
    box(side*6.15,6,1.28,0.64,12,0.6,iron,true);
    box(side*10.6,7.9,1.42,2.8,15.9,2.4,umber,true);
    box(side*10.6,1.25,1.9,3.7,2.55,2.9,stone,true);
    for (const h of [2.55,12.9,13.4]) box(side*10.6,h,2.0,3.12,0.25,2.1,sand);
    // Recessed slots in the buttress.
    for (const dx of [-0.56,0,0.56]) {
      box(x+dx,9.7,2.66,0.39,4.9,0.22,coal);
      box(x+dx,9.6,2.79,0.11,4.35,0.04,0xfc892f,false,true);
    }
    box(side*7.6,3.9,1.86,1.55,5.8,0.75,umber);
    box(side*7.6,4.2,2.28,0.68,3.6,0.20,iron);
    lamp(side*7.6,4.2,2.6);
    for (const z of [-7,-17,-27]) {
      if (side > 0 && z === -27) continue;
      solid.push(drum(side*9.2,1.76,z,0.64,3.6,iron,false,0.23));
      lamp(side*9.2,4.5,z);
    }
  }
  box(0,14.2,-1.4,30,6.4,5.2,stone,true);
  box(0,18.8,-1.8,31,3.9,5.2,umber,true);
  for (const y of [15.3,16.45,17.25]) box(0,y,1.3,28,0.35,1.55,sand);
  arch(0,0,1.5,15.7,14.4,1.8,1.95,umber);
  arch(0,0,2.5,15.3,14.1,0.22,0.28,sand);
  arch(0,0,1.97,13.35,12.73,0.84,0.96,sand);
  arch(0,0,1.86,12.2,11.95,0.25,0.3,brass);
  arch(0,0,0.7,11.6,11.55,0.55,2.6,iron);
  arch(0,0,2.05,11.73,11.62,0.075,0.09,0xffaf53,true);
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
  seal(0,14.8,2.76,1.78);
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
  jar(-8.4,-29.5,1.05);
  jar(-7.1,-28.4,0.64);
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
  box(40,6,-26,1,12,12,stone,true);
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
  box(x,-drop-0.18,z-1,12,0.4,6,stone);
  box(x,12.6-drop,z-2,14,4.4,6,umber,true);
  for (const side of sides) {
    box(x+side*5.8,6-drop,z-1.8,3.8,13,6,stone,true);
    box(x+side*4.6,5-drop,z+1.2,1.75,10.6,2.3,umber,true);
  }
  arch(x,-drop,z+1.3,8.4,10.8,1.25,1.2,stone);
  arch(x,-drop,z+1.9,7.95,10.2,0.2,0.3,brass);
  seal(x,11.7-drop,z+2.13,0.92);
  lamp(x-4.6,4.5-drop,z+2.5);

  // Small stone cairns pick out the two handholds when seen from below.
  for (const [u,y,v] of [[x+4.4,-drop,62.4],[x-4.3,-drop-50,76.6]]) {
    for (let i=0;i<4;i++) {
      const rock = new THREE.DodecahedronGeometry(1,0).scale(1.2-i*0.2,0.42,0.8-i*0.12);
      shape(rock.rotateY(1.3*i),i===2 ? sand : umber,u+Math.sin(i)*0.2,y+0.24+i*0.56,v);
    }
    box(u,1.12+y,v+0.55,0.31,1.72,0.095,indigo);
  }

  model.add(new THREE.Mesh(mergeGeometries(masonry),stoneMaterial(noise)));
  model.add(new THREE.Mesh(mergeGeometries(lit),new THREE.MeshBasicMaterial({vertexColors:true})));
  const collider = new THREE.Mesh(mergeGeometries(solid));
  collider.rotation.y = model.rotation.y = pi/2;
  return {model,collider};
}
