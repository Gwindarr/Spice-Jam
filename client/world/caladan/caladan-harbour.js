// The castle, causeway and harbour share a level, walkable stone terrace.
// The local +Z axis points out to sea from the main gate.
import * as THREE from "three";
import { noise } from "./caladan-sea.js";
import { wetGround, reflectOvercast } from "./caladan-wet.js";
import { addLampHalos } from "./caladan-spray.js";
import { createGuildLighter } from "../../../assets/guild-lighter.js";

const { sin, cos, PI, hypot, abs } = Math;
const apron = 161,
  radius = 59,
  berth = 23,
  scale = 3.5;
const stone = 0x70777c,
  light = 0x879095,
  basalt = 0x282e34,
  slate = 0x25343e;
const brass = 0x71614f,
  amber = 0xff9436,
  gold = 0xffaa4c,
  red = 0x522d26;
const inside = (x, z, w, d) => abs(x) <= w / 2 && abs(z) <= d / 2;

// Lay out the masonry in metres so joints line up between instanced slabs
// of different sizes. Fade them out in the distance to avoid moiré.
function masonry(shader) {
  shader.vertexShader =
    "varying vec3 stonePos; varying vec2 course;\n" +
    shader.vertexShader.replace(
      "#include <worldpos_vertex>",
      `#include <worldpos_vertex>
    stonePos = (modelMatrix * instanceMatrix * vec4(transformed,1.)).xyz;
    course = abs(normal.y) > .8 ? stonePos.xz / vec2(3.,2.) : vec2(stonePos.x + stonePos.z,stonePos.y) / vec2(2.4,1.15);`
    );
  shader.fragmentShader =
    noise +
    "varying vec3 stonePos; varying vec2 course;\n" +
    shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
    vec2 st = course + vec2(.5*mod(floor(course.y),2.),0.);
    vec2 edge = abs(fract(st)-.5);
    float fade = 1.-smoothstep(.08,.45,length(fwidth(course)));
    float seam = smoothstep(.473,.5,max(edge.x,edge.y));
    float grain = n(course*8.)*.11+n(course*29.)*.07;
    float wear = n(stonePos.xz*.21 + stonePos.y*.32)*.22;
    diffuseColor.rgb *= .75 + wear + grain + .23*(hash(floor(st))-.5) - .36*seam*fade;`
    );
}

export function buildHarbour(scene, keep, batch) {
  const deck = keep.h + 9;
  const paving = wetGround(deck);
  const slabs = [],
    roofs = [],
    lights = [],
    drums = [],
    solids = [];
  const box = (x, y, z, w, h, d, c, yaw = 0) => slabs.push([keep.x + x, deck + y, keep.z + z, w, h, d, c, yaw]);
  const glow = (x, y, z, w, h, d, c = amber, yaw = 0) =>
    lights.push([keep.x + x, deck + y, keep.z + z, w, h, d, c, yaw]);
  const drum = (x, y, z, r, h, c) => drums.push([keep.x + x, deck + y, keep.z + z, r, h, r, c]);
  function block(x, z, w, d, top) {
    solids.push({ x, z, w, d, top: deck + top });
  }
  function spire(x, z, w, h) {
    const cap = w * 0.78;
    block(x, z, w + 1.5, w + 1.5, h + cap);
    box(x, h / 2 - 9, z, w, h + 18, w, stone);
    box(x, h * 0.5, z, w + 0.9, h * 0.92, w + 0.9, light);
    for (const s of [-1, 1]) {
      for (const side of [-1, 1]) {
        box(x + s * w * 0.47, h * 0.46, z + side * w * 0.47, 2.5, h * 0.94, 2.5, stone);
      }
      for (let i = -1; i <= 1; i++) {
        const a = w * i * 0.254;
        for (const level of [0.36, 0.74]) {
          const y = level * h;
          const length = 0.21 * h;
          box(x + a, y, z + s * (w * 0.5 + 0.48), w * 0.112, length, 1, basalt);
          box(x + s * (w * 0.5 + 0.48), y, z + a, 1, length, w * 0.112, basalt);
          glow(x + a, y, z + s * (w * 0.5 + 1.02), 0.88, length * 0.81, 0.1);
          glow(x + s * (w * 0.5 + 1.02), y, z + a, 0.1, length * 0.81, 0.88);
        }
      }
    }
    for (const y of [h * 0.18, h * 0.55, h * 0.91, h]) box(x, y, z, w + 2, 1.45, w + 2, basalt);
    box(x, h - 1.4, z, w + 2.4, 0.78, w + 2.4, brass);
    roofs.push([keep.x + x, deck + h + cap * 0.5, keep.z + z, (w + 3) * 0.707, cap, (w + 3) * 0.707, slate]);
    if (h > 52) {
      box(x, h + cap + 3, z, 0.6, 13, 0.6, brass);
      box(x + 6, h + cap + 6, z, 12, 4.2, 0.35, red);
      box(x + 2, h + cap + 6, z, 0.8, 4.2, 0.43, brass);
    }
  }
  function banner(x, y, z, h) {
    box(x, y, z, 6, h, 0.4, red);
    box(x, y + h / 2, z, 8, 0.7, 0.8, brass);
    for (const s of [-1, 1]) box(x + 2.6 * s, y, z + 0.23, 0.32, h, 0.12, brass);
    for (let i = -4; i <= 4; i++) box(x, y + i * 0.64, z + 0.24, 4.2 - abs(i) * 0.9, 0.67, 0.15, brass);
  }
  // A broad foundation anchors the outer walls all the way down the headland.
  box(0, -25, 0, 184, 48, 146, basalt);
  box(0, -4, 0, 187, 7.8, 148, stone);
  box(0, -0.4, 0, 185, 0.8, 146, 0x434a50);
  // Main hall and its asymmetric cluster of tall copper roofs.
  box(-4, 31, -30, 102, 62, 53, stone);
  block(-4, -30, 102, 53, 62);
  for (let j = -2; j <= 2; j++) {
    box(j * 5.5, 46, -3.3, 3.2, 19, 1, basalt);
    glow(j * 5.5, 46, -2.75, 1.6, 16.5, 0.18, amber);
  }
  box(0, 32, -2, 31, 2.3, 5.5, basalt);
  box(0, 33.4, -2, 32, 0.65, 6, brass);
  box(0, 60, -3, 102, 2, 3, basalt);
  spire(-18, -37, 41, 109);
  spire(16, -45, 26, 94);
  spire(-52, -35, 24, 77);
  spire(46, -29, 25, 71);
  for (const s of [-1, 1]) {
    spire(28 * s, -1, 24, s === 1 ? 62 : 55);
    spire(s * 74, -49, 23, s === 1 ? 58 : 52);
    spire(s * 77, 8, 17, 42);
    spire(s * 79, 56, 22, 35);
    spire(s * 21, 60, 17, 38);
    // Curtain walls leave a clear central gate to the causeway.
    box(s * 80, 10, 0, 9, 20, 119, stone);
    block(s * 80, 0, 9, 119, 20);
    box(s * 49, 10, 61, 49, 20, 10, light);
    block(s * 49, 61, 49, 10, 20);
    box(s * 49, 19, 61, 49, 2, 12, basalt);
    for (let j = 0; j < 7; j++) {
      const x = s * (29 + j * 6.4);
      box(x, 10, 66, 2, 22, 3, stone);
      box(x, 21, 61, 4, 2, 11, stone);
      glow(x, 16, 67.6, 0.4, 3, 0.35, amber);
    }
    banner(s * 21, 21, 69.6, 22);
    box(11 * s, 17, -2, 6, 34, 5, basalt);
    banner(11 * s, 21, 1, 18);
    for (let i = 0; i < 6; i++) {
      const z = 8 + i * 9;
      box(12 * s, 1, z, 2, 2, 2, stone);
      block(12 * s, z, 2.4, 2.4, 2.4);
      glow(12 * s, 2.2, z, 1.6, 0.42, 1.6);
    }
  }
  box(0, 13, -2, 16, 26, 4, slate);
  block(0, -2, 28, 6.4, 34);
  for (let i = 0; i < 9; i++) {
    box(i * 1.8 - 7.2, 11, 0.12, 0.25, 22, 0.35, brass);
    // The narrowing staircase meets the doors without a high collision step.
    const width = 22 - i * 0.52;
    box(0, i * 0.44 + 0.22, 10 - i * 1.22, width, 0.44, 1.25, light);
    block(0, 10 - i * 1.22, width, 1.25, (i + 1) * 0.44);
  }
  for (const s of [-1, 1]) {
    for (let j = 0; j < 5; j++) box(s * (11 - j * 0.8), 14 + j, 62, 3, 2, 9, basalt);
    box(s * 10.5, 7, 62, 2, 14, 9, basalt);
    block(s * 10.5, 62, 2.6, 9.4, 19);
  }
  box(0, 22, 62, 28, 6, 9, basalt);
  box(0, 25, 62, 31, 0.9, 10, brass);
  banner(0, 22, 67, 6);
  box(0, 19, -63, 148, 38, 9, stone);
  block(0, -63, 148, 9, 38);

  // A viaduct links the gate to the round landing deck. Approach lights
  // continue onto the apron so the way back is visible in a storm.
  box(0, -2.5, 94, 22, 5, 48, basalt);
  for (let i = 0; i < 5; i++) {
    const z = 76 + i * 7;
    box(0, -0.15, z, 21, 0.34, 6.9, stone);
    for (const s of [-1, 1]) {
      box(10 * s, 0.85, z, 1, 1.7, 7, basalt);
      glow(10 * s, 1.8, z, 0.63, 0.2, 4, amber);
      if (i % 2 === 0) box(8 * s, -deck * 0.5, z, 5, deck + 6, 5, basalt);
    }
  }
  for (const s of [-1, 1]) block(10 * s, 90, 1, 35, 1.7);
  drum(0, -6, apron, radius - 3, 9, basalt);
  drum(0, -2, apron, radius, 3, stone);
  drum(0, -0.3, apron, radius, 0.6, 0x3a4249);
  drum(0, -deck * 0.5 - 3, apron, 24, deck + 5, basalt);
  for (let j = 0; j < 36; j++) {
    const a = (j * PI) / 18;
    if (cos(a) < -0.96) continue;
    const x = sin(a),
      z = cos(a);
    if (j % 3 === 0) drum(x * 46, -deck / 2 - 3, apron + z * 46, 5, deck + 4, basalt);
    box(x * 56, 0.11, apron + z * 56, 8, 0.24, 1.4, basalt, a);
    glow(x * 56, 0.29, apron + z * 56, 3.4, 0.24, 0.8, j % 3 ? amber : gold, a);
  }
  // Inlaid circular touchdown markings, with a broken ring and taxi stripes.
  for (const [r, w] of [
    [25, 0.6],
    [23, 0.3],
    [19, 0.14],
  ]) {
    const line = new THREE.Mesh(
      new THREE.RingGeometry(r - w, r, 80),
      new THREE.MeshBasicMaterial({ color: r === 25 ? amber : 0xa46636, toneMapped: false })
    );
    line.rotation.x = -PI / 2;
    line.position.set(keep.x + berth, deck + 0.045, keep.z + apron);
    scene.add(line);
  }
  for (let j = 0; j < 12; j++) {
    const a = (j * PI) / 6;
    box(berth + 27 * sin(a), 0.04, apron + 27 * cos(a), j % 3 ? 1 : 3, 0.08, 2.8, 0xeac479, a);
  }
  for (const s of [-1, 1]) {
    for (let j = 0; j < 10; j++) glow(s * 7, 0.08, apron - 48 + j * 3.5, 0.38, 0.08, 1.6, gold);
  }
  // Control tower, observation gallery, fuel silos and cargo sheds.
  const tx = -31,
    tz = apron - 27;
  drum(tx, 18, tz, 5.8, 36, stone);
  drum(tx, 3, tz, 7.3, 6, basalt);
  for (const height of [7, 29, 31]) drum(tx, height, tz, 6.25, 0.85, brass);
  for (let i = 0; i < 8; i++) {
    const a = (i * PI) / 4;
    box(tx + 5.8 * sin(a), 17, tz + 5.8 * cos(a), 0.85, 32, 0.7, basalt, a);
  }
  drum(tx, 35, tz, 9, 4, basalt);
  drum(tx, 38, tz, 8, 3, 0x245569);
  drum(tx, 40, tz, 9, 1.5, brass);
  block(tx, tz, 13, 13, 41);
  for (let i = 0; i < 18; i++) {
    const a = (i * PI) / 9;
    glow(tx + 8 * sin(a), 38, tz + 8 * cos(a), 2.1, 0.72, 0.36, gold, a);
  }
  box(tx, 46, tz, 0.7, 12, 0.7, basalt);
  glow(tx, 52, tz, 1.2, 1.4, 1.2, amber);
  for (const z of [apron, apron + 19]) {
    box(-40, 6, z, 18, 12, 16, stone);
    box(-40, 12, z, 19, 1.5, 17, slate);
    box(-31, 4.5, z, 0.8, 9, 12, basalt);
    glow(-30.5, 9.5, z, 0.3, 0.42, 12);
    block(-40, z, 19, 17, 13);
  }
  for (let k = 0; k < 3; k++) {
    const x = -30 + k * 7;
    drum(x, 4, apron + 37, 3, 8, light);
    drum(x, 6, apron + 37, 3.1, 0.8, brass);
    block(x, apron + 37, 6, 6, 8);
  }
  const walls = batch(new THREE.BoxGeometry(), slabs);
  const tiles = batch(new THREE.ConeGeometry(1, 1, 4).rotateY(PI / 4), roofs);
  reflectOvercast(tiles);
  const lamps = batch(new THREE.BoxGeometry(), lights, scene, true);
  addLampHalos(scene, lights);
  lamps.material.toneMapped = false;
  lamps.material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "#include <fog_vertex>",
      "mvPosition.xyz *= .63;\n#include <fog_vertex>"
    );
  };
  const port = batch(new THREE.CylinderGeometry(1, 1, 1, 48), drums);
  for (const mesh of [walls, port]) {
    mesh.material.roughness = 0.85;
    mesh.material.onBeforeCompile = (shader) => {
      masonry(shader);
      paving.apply(shader, "stonePos");
      // Spill from the perimeter lamps and twin rows of taxi lights.
      shader.uniforms.apronCenter = { value: new THREE.Vector2(keep.x, keep.z + apron) };
      shader.fragmentShader =
        "uniform vec2 apronCenter;\n" +
        shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          `
        if (lowGround>.0) {
          vec2 q = stonePos.xz - apronCenter;
          float a = atan(q.x,q.y);
          float angle = floor(a*5.72958+.5)*.174533;
          vec2 lamp = 56.*vec2(sin(angle),cos(angle));
          float rim = length(q-lamp);
          float taxi = length(vec2(abs(q.x)-7.,mod(q.y+48.+1.75,3.5)-1.75));
          float pool = step(-53.76,lamp.y)*exp(-rim*.66)
            + step(-50.,q.y)*step(q.y,-15.)*exp(-taxi*1.23);
          outgoingLight += lowGround*pool*vec3(.58,.126,.017);
        }
        #include <opaque_fragment>`
        );
    };
  }
  for (const mesh of [walls, tiles, port]) mesh.castShadow = mesh.receiveShadow = true;

  const lighter = createGuildLighter(THREE, { mode: "landed", exhaustColor: amber });
  reflectOvercast(lighter.group);
  const pad = new THREE.Vector3(keep.x + berth, deck + scale * 1.58, keep.z + apron);
  const arrival = new THREE.Vector3(keep.x - 6, deck + 2.3, pad.z + 22);
  const orientation = PI * 0.53; // Prow points out along the east approach.
  lighter.group.scale.setScalar(scale);
  scene.add(lighter.group);
  function park() {
    lighter.group.visible = true;
    lighter.group.position.copy(pad);
    lighter.group.rotation.y = orientation;
    lighter.update(0, { mode: "landed" });
  }
  park();
  function onApron(x, z, padding = 0) {
    return hypot(x - keep.x, z - pad.z) <= radius + padding;
  }
  function ground(x, z, y) {
    const u = x - keep.x,
      v = z - keep.z;
    if (abs(u) > 96 || v < -76 || v > apron + radius) return -Infinity;
    let h = -Infinity;
    if (inside(u, v, 185, 146) || inside(u, v - 94, 22, 48) || onApron(x, z)) h = deck;
    if (abs(u) < 14 && abs(v - 62) < 5 && y > deck + 19) h = deck + 25.5;
    for (const b of solids) {
      if (inside(u - b.x, v - b.z, b.w, b.d)) h = Math.max(h, b.top);
    }
    return h;
  }
  // Walk to the hull from any side. Stay clear of the landing struts.
  function nearHull(x, z, padding) {
    const dx = x - pad.x,
      dz = z - pad.z;
    return inside(
      dx * sin(orientation) + dz * cos(orientation),
      dx * cos(orientation) - dz * sin(orientation),
      12.1 * scale + 2 * padding,
      5.55 * scale + 2 * padding
    );
  }
  return { deck, pad, arrival, lighter, orientation, park, onApron, nearHull, ground, paving };
}
