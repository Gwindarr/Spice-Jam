// All distances in metres. The island profiles drive the mesh, the foamy
// shoreline and the flight and swim boundaries in the same coordinate system.
import * as THREE from "three";
import { buildHarbour } from "./caladan-harbour.js";
import { noise } from "./caladan-sea.js";
import { wetGround } from "./caladan-wet.js";
import { addShoreMist } from "./caladan-spray.js";
import { buildCoasts } from "./caladan-routes.js";
import { buildOuterCoast, sailingRadius, shelteredRadius } from "./caladan-coast.js";
import { buildHideout, buildHideoutCoast } from "./caladan-hideout.js";
import { mulberry32 } from "../seed.js";

const { sin, cos, hypot, PI } = Math;
const { smoothstep } = THREE.MathUtils;
const TAU = PI * 2;
const archZ = -86;
export const ruins = { x: 0, z: 244, y: -25 };
export { sailingRadius };

export function buildIslands(scene, mobile) {
  const rand = mulberry32(0x5eacca);
  const distant = mulberry32(0xc0a57);
  const rock = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.49, flatShading: true });
  const coast = wetGround();
  const waterTime = { value: 0 };
  function weathered(material) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.waterTime = waterTime;
      shader.vertexShader =
        "varying vec3 location3;\n" +
        shader.vertexShader.replace(
          "#include <worldpos_vertex>",
          `#include <worldpos_vertex>
        vec4 p3 = vec4(transformed,1.);
        #ifdef USE_INSTANCING
          p3 = instanceMatrix * p3;
        #endif
        location3 = (modelMatrix*p3).xyz;`
        );
      shader.fragmentShader =
        noise +
        "varying vec3 location3; uniform float waterTime;\n" +
        shader.fragmentShader.replace(
          "#include <color_fragment>",
          `#include <color_fragment>
        vec3 w = location3;
        vec2 p = vec2(w.x+w.z*.75,w.y*1.9+w.z*.26);
        float grain=fbm(p*.37);
        float shelf=sin(w.y*2.8+w.x*.13+w.z*.12+grain*3.);
        float lichen=smoothstep(.58,.72,fbm(w.xz*.11+w.y*.016)+.09*grain);
        diffuseColor.rgb *= .52+grain*.72+shelf*.13+.15*n(p*4.);
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.025,.036,.023),.48*lichen);
        if(w.y<0.) {
          vec2 q=w.xz*.29+w.y*.13;
          float caustic = abs(n(q+waterTime*.4)-n(q*1.4-waterTime*.32));
          float submerged = smoothstep(0.,6.,-w.y);
          diffuseColor.rgb += vec3(.07,.28,.24)*(1.-smoothstep(.0,.09,caustic))*submerged;
          diffuseColor.rgb *= mix(vec3(1.),vec3(.17,.96,1.14),submerged);
        }`
        );
      coast.apply(shader, "location3");
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
        // Broad sky sheen on the rain-soaked faces, strongest at grazing angles.
        float grazingLight = 1.-abs(dot(normalize(cameraPosition-w),face));
        float wetRock = smoothstep(1.,6.,w.y)*(1.-smoothstep(.62,.94,face.y));
        outgoingLight -= reflectedLight.directSpecular*.76*wetRock;
        outgoingLight += vec3(.019,.025,.033)*wetRock*(.19+.81*pow(grazingLight,3.))*(.45+grain);
        #include <opaque_fragment>`
      );
    };
    return material;
  }
  weathered(rock);
  const conifers = [],
    boulders = [],
    kelp = [];
  const islands = [];
  const keep = island(-225, -194, 150, 124, 47);
  const falls = island(184, -55, 94, 90, 127);
  island(-119, -205, 51, 66, 51);
  island(252, -234, 93, 104, 63);
  island(-293, 113, 131, 96, 63);
  island(322, 244, 141, 85, 47);
  island(34, 548, 205, 110, 121);
  island(-423, -413, 145, 184, 218);
  island(-267, -663, 159, 108, 166);
  island(611, -360, 189, 249, 228);
  island(-695, 33, 169, 346, 251);
  for (const [x, z, w, h] of [
    [-67, -85, 26, 56],
    [67, -86, 28, 55],
    [-96, 31, 20, 28],
    [134, 82, 19, 35],
    [118, 85, 8, 17],
    [-142, 118, 20, 19],
    [145, 202, 28, 43],
    [-33, -264, 18, 49],
    [-59, -299, 35, 19],
    [109, -343, 36, 74],
    [-368, 264, 48, 75],
  ]) {
    island(x, z, w, w * 1.1, h);
  }
  for (let i = 0; i < 21; i++) {
    const a = (i * TAU) / 21,
      r = 1040 + rand() * 360;
    if (cos(a) < -0.91) continue;
    island(r * sin(a), r * cos(a), 185 + rand() * 225, 161 + rand() * 168, 105 + rand() * 245);
  }
  // The old horizon is now a belt of navigable straits. A second belt
  // breaks up the open ocean, leaving a northern and eastern trade route.
  const outer = mulberry32(7917);
  for (let i = 0; i < 42; i++) {
    const a = ((i + outer() * 0.35) * TAU) / 42;
    const r = 1740 + outer() * 610;
    island(r * sin(a), r * cos(a), 65 + outer() * 135, 75 + outer() * 155, 65 + outer() * 240);
  }
  buildCoasts(island, mulberry32(0x5a11));
  buildOuterCoast(island);
  buildHideoutCoast(island);

  // The water depth map, projectiles and flight probes sample this often.
  // Index the complete irregular shoreline, including the submerged shelf.
  const cells = new Map();
  const cell = (x) => Math.floor(x / 256);
  const key = (i, j) => i * 128 + j;
  for (const i of islands) {
    for (let u = cell(i.x - 1.7 * i.w); u <= cell(i.x + 1.7 * i.w); u++) {
      for (let v = cell(i.z - 1.7 * i.d); v <= cell(i.z + 1.7 * i.d); v++) {
        const id = key(u, v);
        if (!cells.has(id)) cells.set(id, []);
        cells.get(id).push(i);
      }
    }
  }
  function island(x, z, w, d, h) {
    const phase = (hypot(x, z) > shelteredRadius ? distant() : rand()) * TAU;
    const data = { x, z, w, d, h, phase };
    islands.push(data);
    return data;
  }
  function profile(i, x, z) {
    const u = (x - i.x) / i.w,
      v = (z - i.z) / i.d;
    const t = Math.atan2(v, u) + i.phase;
    const r = hypot(u, v) * (1 + 0.085 * sin(4 * t) + 0.057 * cos(7 * t) + 0.032 * sin(13 * t) + 0.018 * cos(25 * t));
    const cliff = 1 - smoothstep(r, 0.67, 1.02);
    const summit = 0.77 + 0.23 * (1 - smoothstep(r, 0.12, 0.74));
    const crag = (sin(11 * u + 3 * v) + sin(17 * v - 8 * u) * 0.57 + cos(27 * v + 13 * u) * 0.43) * 0.062;
    const ridge = i.h * (cliff * summit + crag * smoothstep(r, 0.13, 0.52) * smoothstep(cliff, 0, 0.3));
    return ridge - 34 * smoothstep(r, 0.91, 1.36);
  }
  function seabed(x, z) {
    const basin = -34 + 2.3 * cos(x * 0.065 + sin(z * 0.28)) + 2.6 * sin(z * 0.04 + x * 0.056);
    return THREE.MathUtils.lerp(ruins.y, basin, smoothstep(hypot(x - ruins.x, z - ruins.z), 22, 54));
  }
  function land(x, z) {
    let y = seabed(x, z);
    const local = cells.get(key(cell(x), cell(z)));
    if (!local) return y;
    for (const i of local) {
      if (Math.abs(i.x - x) > 1.7 * i.w || Math.abs(i.z - z) > 1.7 * i.d) continue;
      y = Math.max(y, profile(i, x, z));
    }
    return y;
  }
  function patch(x, z, width, depth, count, height, under = false) {
    const scatter = hypot(x, z) > shelteredRadius ? distant : rand;
    const g = new THREE.PlaneGeometry(width, depth, count, count);
    g.rotateX(-PI / 2);
    const points = g.attributes.position,
      colors = new Float32Array(points.count * 3);
    const color = new THREE.Color();
    for (let j = 0; j < points.count; j++) {
      const u = points.getX(j) + x,
        v = points.getZ(j) + z;
      const h = height(u, v);
      points.setXYZ(j, u, h, v);
    }
    g.computeVertexNormals();
    for (let j = 0; j < points.count; j++) {
      const u = points.getX(j),
        v = points.getZ(j),
        h = points.getY(j);
      const slope = g.attributes.normal.getY(j);
      const moss = smoothstep(slope, 0.48, 0.93) * smoothstep(h, 2, 17);
      const bands = sin(h * 1.7 + 0.17 * u + 0.08 * v) + 0.65 * sin(h * 0.63 + sin(u * 0.104));
      color.set(under ? 0x455960 : h < 4 ? 0x1c1e20 : bands > 0 ? 0x282e34 : 0x1b1f24);
      color.lerp(grass, moss).multiplyScalar(0.83 + 0.18 * scatter() + 0.1 * bands + 0.14 * sin(0.11 * u + 0.04 * v));
      if (v < -2500 && h > 205)
        color.lerp(snow, smoothstep(h + bands * 15, 205, 280) * smoothstep(slope, 0.15, 0.65));
      if (h < 1) color.multiplyScalar(0.68);
      color.toArray(colors, 3 * j);
      if (
        !under &&
        slope > 0.83 &&
        h > 7 &&
        scatter() < 0.31 &&
        (hypot(x, z) < 790 || (x > 2500 && h < 130)) &&
        hypot(u - keep.x, v - keep.z) > 124 &&
        Math.abs(u - falls.x) > 10
      ) {
        const scale = 2 + scatter() * 7;
        conifers.push([u, h - 1, v, scale * 0.38, scale, scale * 0.38, scatter() > 0.6 ? 0x2c352a : 0x202b26]);
      }
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const mesh = new THREE.Mesh(g, rock);
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  }
  const grass = new THREE.Color(0x3a4235);
  const shoreMist = addShoreMist(scene, islands, profile, land, waterTime);
  const snow = new THREE.Color(0xe4eeee);
  for (const i of islands) {
    const far = hypot(i.x, i.z) > 800;
    const count = far ? (mobile ? 22 : 32) : i.w < 56 ? 36 : mobile ? 54 : 85;
    i.mesh = patch(i.x, i.z, i.w * 3.2, i.d * 3.2, count, (x, z) => profile(i, x, z));
    if (far) continue;
    for (let j = 0; j < 95; j++) {
      const angle = rand() * TAU,
        r = 0.62 + rand() * 0.56;
      const x = i.x + i.w * r * cos(angle),
        z = i.z + i.d * r * sin(angle),
        y = profile(i, x, z);
      if (y < -7 || hypot(x - keep.x, z - keep.z) < 124) continue;
      const w = 1.7 + rand() * Math.min(8, i.w * 0.23);
      boulders.push([x, y - 2, z, w, w * (1 + rand() * 1.6), w * 0.8, rand() > 0.5 ? 0x282e34 : 0x1b1f24]);
    }
  }

  // A vaulted basalt bridge with a clear opening on the arrival flight path.
  const arch = new THREE.Group();
  scene.add(arch);
  const archRange = (x) => Math.sqrt(Math.max(0, 1 - (x / 55) ** 2)) * 65;
  const ribs = 100,
    sides = 16;
  const vertices = [],
    indices = [],
    colors = [];
  const tint = new THREE.Color();
  for (let i = 0; i <= ribs; i++) {
    const a = (PI * i) / ribs;
    for (let j = 0; j < sides; j++) {
      const b = (j * TAU) / sides;
      const k = 1.7 * sin(a * 19) + sin(a * 41 + b) + rand() * 1.6;
      const x = cos(a) * (65 + (11 + k) * cos(b));
      const y = sin(a) * (76 + (12 + k) * cos(b)) - 2;
      const z = archZ + (15 + k) * sin(b) + 4 * sin(a * 3);
      vertices.push(x, y, z);
      tint.set(cos(b) * sin(a) > 0.64 ? 0x2c352a : 0x282e34).multiplyScalar(0.65 + 0.42 * rand());
      tint.toArray(colors, colors.length);
      if (i === ribs) continue;
      const u = i * sides + j,
        v = i * sides + ((j + 1) % sides);
      indices.push(u, u + sides, v, v, u + sides, v + sides);
    }
  }
  const vault = new THREE.BufferGeometry();
  vault.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  vault.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  vault.setIndex(indices);
  vault.computeVertexNormals();
  arch.add(new THREE.Mesh(vault, rock));

  // A drowned processional way, with broken colonnades and scattered stone.
  const submerged = new THREE.Group();
  scene.add(submerged);
  const floor = patch(0, 0, sailingRadius * 2.2, sailingRadius * 2.2, 206, seabed, true);
  submerged.add(floor);
  const columns = [],
    steps = [],
    carved = [];
  const masonry = [];
  function block(x, y, z, w, h, d) {
    masonry.push({ x, y, z, w: w / 2, h: h / 2, d: d / 2 });
  }
  for (let i = 0; i < 10; i++) {
    const z = ruins.z + 12 - i * 7;
    steps.push([0, ruins.y + 0.2, z, 13, 0.8, 6.85, 0x74776c]);
    for (const side of [-1, 1]) {
      const h = i % 3 === 0 ? 13 : 3 + rand() * 9;
      columns.push([side * 5, ruins.y + h / 2, z, 1.1, h, 1.1, 0x87948a]);
      block(side * 5, ruins.y + h / 2, z, 2.1, h, 2.1);
      for (const f of [0.12, 0.84, 0.93]) carved.push([side * 5, ruins.y + h * f, z, 1.19, 0.41, 1.19, 0x435960]);
      for (const y of [1, h]) steps.push([side * 5, ruins.y + y, z, 2.9, 1.15, 2.9, 0x879084]);
    }
    if (i % 3 === 0) {
      steps.push([0, ruins.y + 14, z, 13, 1.6, 2.9, 0x899380]);
      steps.push([0, ruins.y + 15, z, 14, 0.52, 3.5, 0x486360]);
      steps.push([0, ruins.y + 15.6, z, 10, 0.63, 2.25, 0x748583]);
      block(0, ruins.y + 14.4, z, 13, 2.6, 3);
      for (let k = -5; k < 6; k++) steps.push([k, ruins.y + 14, z + 1.48, 0.39, 1, 0.18, 0x49624c]);
    }
  }
  for (let i = 0; i < 320; i++) {
    const side = rand() > 0.5 ? 1 : -1,
      x = side * (6 + rand() * 41),
      z = ruins.z + rand() * 84 - 56;
    kelp.push([x, seabed(x, z), z, 0.44, 3 + rand() * 8, 0.64, rand() > 0.6 ? 0x538d67 : 0x2c6b63]);
  }
  function batch(geometry, items, parent = scene, emissive = false) {
    const material = emissive
      ? new THREE.MeshBasicMaterial()
      : new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.93 });
    if (items === boulders || items === steps || items === columns) weathered(material);
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    const dummy = new THREE.Object3D();
    items.forEach(([x, y, z, w, h, d, color, yaw = 0], idx) => {
      dummy.position.set(x, y, z);
      dummy.scale.set(w, h, d);
      dummy.rotation.y = yaw;
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
      mesh.setColorAt(idx, tint.set(color));
    });
    parent.add(mesh);
    return mesh;
  }
  batch(new THREE.ConeGeometry(1, 1, 6).translate(0, 0.5, 0), conifers);
  batch(new THREE.DodecahedronGeometry(1), boulders);
  const harbour = buildHarbour(scene, keep, batch);
  const cove = buildHideout(scene, batch);
  batch(new THREE.CylinderGeometry(0.8, 1, 1, 10), columns, submerged);
  batch(new THREE.CylinderGeometry(1, 1, 1, 12), carved, submerged);
  batch(new THREE.BoxGeometry(), steps, submerged);
  batch(new THREE.ConeGeometry(1, 1, 5), kelp, submerged);

  // Streams pour from the summit across the cliff edge. Vertical streaks
  // accelerate towards the sea, with a lingering cloud of spray at the foot.
  const streams = [],
    mist = [];
  for (const [dx, width] of [
    [-11, 11],
    [6, 5],
    [19, 2.5],
  ]) {
    const angle = -0.78,
      ux = sin(angle),
      uz = cos(angle);
    function course(r, offset) {
      return [falls.x + ux * r + uz * offset, falls.z + uz * r - ux * offset];
    }
    const edge = falls.d * 0.56,
      lip = falls.d * 1.17,
      top = land(...course(edge, dx));
    const waterfall = new THREE.PlaneGeometry(width, 1, 12, 48);
    const p = waterfall.attributes.position;
    for (let j = 0; j < p.count; j++) {
      const v = 0.5 - p.getY(j);
      const r = edge + Math.min(1, v * 2.7) * (lip - edge) + v * 5;
      const [x, z] = course(r, dx + p.getX(j) * (1 + v * 0.42));
      const h = Math.max(land(x, z) + 0.4, top * (1 - v * v) - 1);
      p.setXYZ(j, x, h, z + rand() * 0.68);
    }
    const material = new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 } },
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      vertexShader: `varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 v;uniform float time;
        void main(){
          float s=.72+.19*sin(v.x*89.+sin(25.*v.y+time*4.))+.09*sin(90.*v.y+time*14.+sin(v.x*51.));
          gl_FragColor=vec4(.44,.52,.56,s*.78*smoothstep(0.,.14,min(v.x,1.-v.x)));
        }`,
    });
    scene.add(new THREE.Mesh(waterfall, material));
    streams.push(material.uniforms.time);
    for (let j = 0; j < 110; j++) {
      const [x, z] = course(lip + 3 + rand() * 10, dx + (rand() - 0.5) * width * 2.4);
      mist.push(x, rand() * 11, z);
    }
  }
  const sprayGeometry = new THREE.BufferGeometry();
  sprayGeometry.setAttribute("position", new THREE.Float32BufferAttribute(mist, 3));
  const spray = new THREE.Points(
    sprayGeometry,
    new THREE.PointsMaterial({ size: 6, color: 0xafc0c8, transparent: true, opacity: 0.14, depthWrite: false })
  );
  spray.material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
      diffuseColor.a *= 1.-smoothstep(.06,.50,distance(gl_PointCoord,vec2(.5)));
      #include <opaque_fragment>`
    );
  };
  scene.add(spray);
  const school = new THREE.BufferGeometry();
  // Silver fish with a deep body, narrow tail stock and forked fins.
  const shape = [];
  for (const side of [-1, 1]) {
    const nose = [0, 0, 0.84],
      top = [0, 0.27, 0.1],
      belly = [0, -0.21, 0.22],
      tail = [0, 0, -0.59];
    const flank = [0.14 * side, 0, 0.15];
    shape.push(
      ...flank,
      ...nose,
      ...top,
      ...flank,
      ...top,
      ...tail,
      ...flank,
      ...tail,
      ...belly,
      ...flank,
      ...belly,
      ...nose,
      ...tail,
      0,
      side * 0.31,
      -0.97,
      0,
      0,
      -0.83
    );
  }
  school.setAttribute("position", new THREE.Float32BufferAttribute(shape, 3));
  school.computeVertexNormals();
  const fish = new THREE.InstancedMesh(
    school,
    new THREE.MeshStandardMaterial({
      color: 0x83ced0,
      side: THREE.DoubleSide,
      emissive: 0x0b3330,
    }),
    42
  );
  submerged.add(fish);
  const dummy = new THREE.Object3D();
  function update(time, under, camera) {
    for (const i of islands) {
      const reach = (under ? 200 : 2200) + Math.max(i.w, i.d) * 1.6;
      i.mesh.visible = (camera.x - i.x) ** 2 + (camera.z - i.z) ** 2 < reach ** 2;
    }
    waterTime.value = time;
    shoreMist.visible = !under && camera.y < 360;
    for (const timer of streams) timer.value = time;
    spray.position.y = sin(time * 2) * 1.2;
    submerged.visible = under;
    if (!under) return;
    for (let k = 0; k < fish.count; k++) {
      const angle = time * 0.28 + k * 1.39;
      dummy.position.set((10 + (k % 6)) * cos(angle), -14 + 3 * sin(k + time * 0.49), ruins.z + 18 * sin(angle));
      dummy.rotation.y = -angle + 0.19 * sin(k + time * 9);
      dummy.scale.setScalar(0.7 + 0.22 * sin(k * 34));
      dummy.updateMatrix();
      fish.setMatrixAt(k, dummy.matrix);
    }
    fish.instanceMatrix.needsUpdate = true;
    fish.frustumCulled = false;
  }
  function ground(x, z, y) {
    let height = land(x, z);
    if (Math.abs(z - archZ) < 20 && Math.abs(x) < 65 && y > archRange(x) - 3) {
      height = Math.max(height, 90 * Math.sqrt(1 - (x / 65) ** 2));
    }
    return Math.max(height, harbour.ground(x, z, y), cove.ground(x, z));
  }
  function roof(x, z) {
    if (Math.abs(z - archZ) > 21 || Math.abs(x) > 56) return Infinity;
    return archRange(x) - 5;
  }
  function inRuins(x, y, z) {
    if (y >= 0 || Math.abs(x) > 9 || Math.abs(z - ruins.z) > 61) return false;
    return masonry.some(
      (box) =>
        Math.abs(x - box.x) < box.w + 0.4 && Math.abs(y - box.y) < box.h + 0.4 && Math.abs(z - box.z) < box.d + 0.4
    );
  }
  return { land, ground, roof, inRuins, update, keep, falls, harbour, cove, coast };
}
