// Arrakeen: the walled city under the Shield Wall, its Residency and its landing field.
// Everything is laid out in metres from the city's centre: +x east, +z south, y above the streets.
import * as THREE from "three";
import { createCityKit } from "./city-kit.js";
import { bindAtmosphere } from "./fx.js";
import { mulberry32 } from "./seed.js";

const PLASTER = [0xb99770, 0xa98560, 0xc4a27a, 0x9c7a58, 0xb58c66];
const TRIM = 0x7d5f45, STONE = 0x9d7d5f, PALE = 0xb8a387, DARK = 0x1a120d, METAL = 0x4f4840, WOOD = 0x4b3322;
const CLOTH = [0x8e4526, 0xb27a3c, 0x54606a, 0x7a3a2c, 0xa79473];
const WALL = { west: -418, east: 150, north: -156, south: 154, height: 30, thick: 10 };
const AVENUE = -140;         // x of the main street, from the gate to the Residency
const EAST_GATE = -20;       // z of the gate to the landing field
const FIELD = { x: 296, z: -28, radius: 88, height: 4 };

// Departure apron in front of the orbital lighter.
export function guildPort(site) {
  return { x:site.x+FIELD.x, y:site.y+FIELD.height, z:site.z+FIELD.z };
}

function createCityMaterial(baseY) {
  const bounce = { value: 0 }; // daylight reflected between the walls, so shade is not black
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    bindAtmosphere(shader);
    shader.uniforms.uCityBase = { value: baseY };
    shader.uniforms.uBounce = bounce;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aWear;\nvarying float vWear;\nvarying vec3 vCityW;\nvarying vec3 vCityN;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWear = aWear;\nvCityW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvCityN = objectNormal;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
uniform float uCityBase; uniform float uBounce; varying float vWear; varying vec3 vCityW; varying vec3 vCityN;
float cHash(vec3 p){p=fract(p*0.3183099+vec3(0.1,0.2,0.3));p*=17.0;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float cNoise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.0-2.0*f);
return mix(mix(mix(cHash(i),cHash(i+vec3(1,0,0)),f.x),mix(cHash(i+vec3(0,1,0)),cHash(i+vec3(1,1,0)),f.x),f.y),
mix(mix(cHash(i+vec3(0,0,1)),cHash(i+vec3(1,0,1)),f.x),mix(cHash(i+vec3(0,1,1)),cHash(i+vec3(1,1,1)),f.x),f.y),f.z);}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
{
  vec3 w = vCityW;
  float up = abs(normalize(vCityN).y), high = w.y - uCityBase, far = length(vViewPosition);
  // Old plaster: broad fading, patches worn to the mud brick, and stains running down from the roof.
  float broad = cNoise(w * 0.075), patchy = 0.7 * cNoise(w * vec3(0.12, 0.17, 0.12) + 9.0) + 0.3 * cNoise(w * 0.7);
  float streak = cNoise(vec3(w.x * 0.95, w.y * 0.05, w.z * 0.95));
  vec3 c = diffuseColor.rgb * (0.8 + 0.36 * broad);
  c = mix(c, c * vec3(0.68, 0.58, 0.5), smoothstep(0.56, 0.8, patchy) * 0.5);
  c *= 1.0 - 0.3 * smoothstep(0.52, 0.86, streak) * (1.0 - up);
  float near = 1.0 - smoothstep(18.0, 95.0, far);
  c *= 1.0 + near * (0.24 * (cNoise(w * 2.3) - 0.5) + 0.3 * (cNoise(w * 9.0) - 0.5));
  float course = abs(fract(w.y / 1.9 + 0.04 * patchy) - 0.5);
  c *= 1.0 - near * 0.2 * smoothstep(0.46, 0.5, course) * (1.0 - up);
  // Sand lies on every ledge and is blown up against the foot of each wall.
  float drift = max(smoothstep(0.7, 0.95, up) * (0.35 + 0.5 * cNoise(w * 0.21)),
    (1.0 - smoothstep(0.0, 4.5, high + 3.0 * (cNoise(w * 0.3) - 0.5))) * 0.55);
  c = mix(c, vec3(0.55, 0.31, 0.15), drift * 0.7);
  c *= mix(0.68, 1.0, smoothstep(-0.5, 5.0, high));
  diffuseColor.rgb = mix(diffuseColor.rgb * (0.86 + 0.28 * patchy), c, vWear);
}`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
  // Cloth lets some of the sun through, so it glows more than a wall does.
  totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.8, 0.6) * uBounce * mix(1.7, 1.0, step(0.05, vWear));`);
  };
  material.userData.bounce = bounce;
  material.customProgramCacheKey = () => "spice-city-v1";
  return material;
}

function createGlowMaterial() {
  const material = new THREE.MeshStandardMaterial({ color: 0x2a1c12, roughness: 0.6, emissive: 0xffa04a, emissiveIntensity: 0 });
  material.onBeforeCompile = bindAtmosphere;
  return material;
}

export function buildArrakeen(site, { shadows = true } = {}) {
  const kit = createCityKit();
  const { box, quad, lathe, loft, stairs, cloth } = kit;
  const rng = mulberry32(0xa77a4ee);
  const between = (a, b) => a + (b - a) * rng();
  const pick = list => list[Math.floor(rng() * list.length)];

  // A narrow opening set in a wall: x, z on the wall's foot line, (nx, nz) pointing out of it.
  function opening(x, y, z, nx, nz, w, h, { lit = false, hood = true, trim = TRIM } = {}) {
    const yaw = Math.atan2(nx, nz);
    box(x - nx * 0.42, y, z - nz * 0.42, w, h, 1, { yaw, color: DARK, wear: 0, layer: lit ? "glow" : "stone" });
    if (!hood) return;
    box(x, y + h, z, w + 1.1, 0.5, 1.5, { yaw, color: trim, under: true });
    for (const side of [-1, 1]) {
      const reach = side * (w / 2 + 0.25);
      box(x + nz * reach, y, z - nx * reach, 0.5, h, 1.3, { yaw, color: trim });
    }
  }

  function rail(x0, z0, x1, z1, y, color, height = 1.4, thick = 0.8) {
    const length = Math.hypot(x1 - x0, z1 - z0);
    if (length < 0.5) return;
    box((x0 + x1) / 2, y, (z0 + z1) / 2, thick, height, length, { yaw: Math.atan2(x1 - x0, z1 - z0), color, solid: true });
  }

  function windtrap(x, y, z, size, yaw) {
    box(x, y, z, size, size * 1.9, size, { yaw, color: TRIM, taper: size * 0.08, solid: true });
    const nx = Math.sin(yaw), nz = Math.cos(yaw);
    for (let i = 0; i < 5; i += 1) {
      box(x + nx * size * 0.45, y + size * (0.5 + i * 0.25), z + nz * size * 0.45, size * 0.76, size * 0.07, size * 0.22, { yaw, color: METAL, wear: 0, under: true });
    }
    box(x, y + size * 1.9, z, size * 1.12, size * 0.16, size * 1.12, { yaw, color: STONE, under: true });
  }

  function building(x, z, w, d, h) {
    const color = pick(PLASTER);
    const climb = h < 16 && d > h * 1.5 + 5 && w > 15 && rng() < 0.6; // an outside stair to the roof
    let bx = x, bw = w;
    if (climb) { bw = w - 4; bx = x + 2; }
    const taper = climb ? 0.25 : between(0.3, 1.1);
    box(bx, -3, z, bw, h + 3, d, { color, taper, solid: true });
    const x0 = bx - bw / 2 + taper + 0.4, x1 = bx + bw / 2 - taper - 0.4;
    const z0 = z - d / 2 + taper + 0.4, z1 = z + d / 2 - taper - 0.4;
    if (climb) {
      const run = h * 1.5;
      stairs(x - w / 2 + 1.9, 0, z + d / 2 - 1, 0, -1, run, h, 3.6, { color: TRIM });
      const landing = z + d / 2 - 1 - run;
      box(x - w / 2 + 1.9, 0, landing - 2, 3.6, h, 4, { color: TRIM, solid: true });
      rail(x0, z1, x0, landing + 0.2, h, color);
      rail(x0, landing - 4, x0, z0, h, color);
    } else rail(x0, z1, x0, z0, h, color);
    rail(x1, z1, x1, z0, h, color);
    rail(x0, z1, x1, z1, h, color);
    rail(x0, z0, x1, z0, h, color);
    if (rng() < 0.5) box(bx, h * 0.62, z, bw + 0.5 - taper, 0.7, d + 0.5 - taper, { color: TRIM, under: true });

    // Doors and deep, narrow windows. The stair side stays blank.
    const inset = y => taper * (y + 3) / (h + 3);
    for (const [nx, nz, span, reach] of [[0, 1, bw, d / 2], [0, -1, bw, d / 2], [1, 0, d, bw / 2], [-1, 0, d, bw / 2]]) {
      if (climb && nx === -1) continue;
      const put = (along, y, width, height, options) => opening(
        bx + nx * (reach - inset(y)) + nz * along, y, z + nz * (reach - inset(y)) - nx * along, nx, nz, width, height, options);
      const door = between(-0.25, 0.25) * span;
      put(door, 0, 3.6, 6.6);
      for (let y = 8.5; y < h - 5; y += 9) {
        const count = Math.floor((span - 5) / 7);
        for (let i = 0; i < count; i += 1) {
          if (rng() < 0.3) continue;
          put((i - (count - 1) / 2) * 7, y, between(0.9, 1.5), between(2.6, 3.8), { lit: rng() < 0.45, hood: rng() < 0.7 });
        }
      }
    }

    // Roofs are where people work and sleep: huts, cisterns, domes, windtraps and masts.
    const roof = rng(), rx = bx + between(-0.18, 0.18) * bw, rz = z + between(-0.18, 0.18) * d;
    if (roof < 0.3 && Math.min(bw, d) > 13) windtrap(rx, h, rz, between(4, 6), pick([0, 1, 2, 3]) * Math.PI / 2);
    else if (roof < 0.48 && Math.min(bw, d) > 15 && !climb) {
      const r = Math.min(bw, d) * 0.32, dome = [[r + 0.5, 0], [r + 0.5, 1.4], [r, 1.5]];
      for (let i = 1; i <= 6; i += 1) dome.push([r * Math.cos(i * Math.PI / 12), 1.5 + r * 0.85 * Math.sin(i * Math.PI / 12)]);
      lathe(bx, h, z, dome, 20, { color, solid: true });
    } else if (roof < 0.75) {
      box(rx, h, rz, between(5, 8), between(5, 7), between(5, 8), { color: pick(PLASTER), taper: 0.3, solid: true });
      lathe(bx + bw * 0.27, h, z - d * 0.25, [[1.3, 0], [1.5, 1.4], [1.2, 2.8], [0, 3.1]], 10, { color: TRIM, solid: true });
    }
    if (rng() < 0.3) {
      const mast = between(7, 15);
      box(x1 - 1, h, z1 - 1, 0.28, mast, 0.28, { color: METAL, wear: 0 });
      box(x1 - 1, h + mast * 0.8, z1 - 1, 2.6, 0.16, 0.16, { color: METAL, wear: 0, under: true });
    }
  }

  // Splits a block into house plots, leaving an alley at some of the cuts.
  function block(x0, z0, x1, z1) {
    const w = x1 - x0, d = z1 - z0, longest = Math.max(w, d);
    if (longest > 34 || (longest > 25 && rng() < 0.45)) {
      const cut = between(0.4, 0.6) * longest, gap = rng() < 0.35 ? 2.6 : 0.12;
      if (w > d) { block(x0, z0, x0 + cut - gap, z1); block(x0 + cut + gap, z0, x1, z1); }
      else { block(x0, z0, x1, z0 + cut - gap); block(x0, z0 + cut + gap, x1, z1); }
      return;
    }
    const x = (x0 + x1) / 2, z = (z0 + z1) / 2;
    const nearCentre = Math.max(0, 1 - Math.hypot(x - AVENUE, z + 60) / 260); // taller towards the Residency
    building(x, z, w, d, 10 + between(0, 9) + nearCentre * between(4, 17));
  }

  function wallRun(x0, z0, x1, z1, inX, inZ) {
    const length = Math.hypot(x1 - x0, z1 - z0), yaw = Math.atan2(x1 - x0, z1 - z0);
    const dx = (x1 - x0) / length, dz = (z1 - z0) / length, { height, thick } = WALL;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, edge = thick / 2 - 1.3;
    box(cx, -5, cz, thick, height + 5, length, { yaw, color: STONE, taper: 1, solid: true });
    box(cx - inX * edge, height, cz - inZ * edge, 1.2, 2.4, length, { yaw, color: STONE, solid: true });
    for (let t = 3; t < length - 1; t += 6) box(x0 + dx * t - inX * edge, height + 2.4, z0 + dz * t - inZ * edge, 1.2, 2.2, 3.2, { yaw, color: STONE });
    for (let t = 24; t < length - 12; t += 44) box(x0 + dx * t - inX * thick / 2, -5, z0 + dz * t - inZ * thick / 2, 6, height + 1, 8, { yaw, color: TRIM, taper: 1.8, solid: true });
  }

  function gate(x, z, alongX, width, tower, height) {
    for (const side of [-1, 1]) {
      const reach = side * (width / 2 + tower / 2), tx = x + (alongX ? reach : 0), tz = z + (alongX ? 0 : reach);
      box(tx, -5, tz, tower, height + 5, tower, { color: STONE, taper: 2.4, solid: true });
      box(tx, height, tz, tower - 2, 3, tower - 2, { color: TRIM, under: true, solid: true });
      box(tx, height + 3, tz, tower - 9, 6, tower - 9, { color: STONE, taper: 0.8, solid: true });
      for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        for (const y of [height * 0.5, height * 0.74]) opening(tx + nx * (tower / 2 - 2.4 * y / height + 0.1), y, tz + nz * (tower / 2 - 2.4 * y / height + 0.1), nx, nz, 1.4, 5.5, { lit: true });
      }
    }
    // The arch between the towers, cut in facets.
    const spring = height * 0.42, crown = height * 0.64, top = height * 0.88, deep = tower * 0.7, half = width / 2 + 1.5, n = 10;
    for (let i = 0; i < n; i += 1) {
      const at = k => { const a = Math.PI * (1 - k / n); return [Math.cos(a) * half, spring + Math.sin(a) * (crown - spring)]; };
      const [a0, y0] = at(i), [a1, y1] = at(i + 1);
      const p = (a, y, s) => alongX ? [x + a, y, z + s * deep / 2] : [x + s * deep / 2, y, z - a];
      const style = { color: STONE, solid: true };
      quad(p(a0, y0, 1), p(a1, y1, 1), p(a1, top, 1), p(a0, top, 1), style);
      quad(p(a1, y1, -1), p(a0, y0, -1), p(a0, top, -1), p(a1, top, -1), style);
      quad(p(a0, y0, -1), p(a1, y1, -1), p(a1, y1, 1), p(a0, y0, 1), { ...style, color: TRIM });
      quad(p(a0, top, 1), p(a1, top, 1), p(a1, top, -1), p(a0, top, -1), style);
    }
  }

  function buildWalls() {
    const { west, east, north, south } = WALL, gap = 34;
    wallRun(west, south, AVENUE - gap, south, 0, -1);
    wallRun(AVENUE + gap, south, east, south, 0, -1);
    wallRun(west, north, west, south, 1, 0);
    wallRun(west, north, east, north, 0, 1);
    wallRun(east, north, east, EAST_GATE - 26, -1, 0);
    wallRun(east, EAST_GATE + 26, east, south, -1, 0);
    for (const [x, z] of [[west, south], [east, south], [west, north], [east, north]]) {
      box(x, -5, z, 22, 46, 22, { color: STONE, taper: 2.2, solid: true });
      box(x, 41, z, 19.5, 2.6, 19.5, { color: TRIM, under: true, solid: true });
    }
    gate(AVENUE, south, true, 26, 24, 54);
    gate(east, EAST_GATE, false, 20, 18, 42);
    // Stairs up to the walk along the top of the southern wall.
    for (const side of [-1, 1]) stairs(AVENUE + side * 92, 0, south - 7, -side, 0, WALL.height * 1.55, WALL.height, 4.5, { color: TRIM });
  }

  function buildResidency() {
    const x = AVENUE, back = WALL.north + 6;
    const tier = (y, w, h, d, taper) => {
      const z = back + d / 2;
      box(x, y ? y - 0.5 : -4, z, w, h + (y ? 0.5 : 4), d, { color: 0xcdb798, taper, solid: true });
      box(x, y + h, z, w - taper * 2 + 1.6, 1.6, d - taper * 2 + 1.6, { color: TRIM, under: true, solid: true });
      const front = z + d / 2, count = Math.floor(w / 13);
      for (let i = 0; i <= count; i += 1) { // buttresses, with slit windows between them
        const u = (i - count / 2) * (w - 12) / count;
        if (y === 0 && Math.abs(u) < 17) continue;
        box(x + u, y, front - taper * 0.5, 3.4, h * 0.93, taper + 3.2, { color: PALE, taper: 0.7, solid: true });
        if (i === count) continue;
        for (let level = y + 9; level < y + h - 9; level += 12) {
          opening(x + u + (w - 12) / count / 2, level, front - taper * (level - y) / h, 0, 1, 1.5, 6.5, { lit: rng() < 0.6 });
        }
      }
      return front;
    };
    const front = tier(0, 236, 38, 92, 6);
    tier(39.6, 184, 34, 72, 5);
    tier(75.2, 128, 30, 56, 5);
    tier(106.8, 70, 26, 42, 4);
    for (const side of [-1, 1]) { // corner towers
      const tx = x + side * 106, tz = back + 78;
      box(tx, -4, tz, 34, 80, 34, { color: PALE, taper: 5, solid: true });
      box(tx, 76, tz, 26.5, 2, 26.5, { color: TRIM, under: true, solid: true });
      const crown = [[10, 0]];
      for (let i = 1; i <= 6; i += 1) crown.push([10 * Math.cos(i * Math.PI / 12), 11 * Math.sin(i * Math.PI / 12)]);
      lathe(tx, 78, tz, crown, 24, { color: 0xcdb798, solid: true });
      for (const y of [22, 40, 58]) opening(tx, y, tz + 17 - 5 * (y + 4) / 80, 0, 1, 1.8, 8, { lit: true });
    }
    // The portal: a tall frame around bronze doors, at the head of a broad stair.
    box(x, 0, front + 1, 36, 34, 12, { color: STONE, taper: 2, solid: true });
    box(x, 5, front + 6.4, 17, 24, 1.6, { color: 0x3c2a1a, wear: 0, taper: 0.5, solid: true });
    for (const u of [-6, -2, 2, 6]) box(x + u, 5, front + 7, 0.5, 23, 1.3, { color: 0x6b4a28, wear: 0 });
    for (const side of [-1, 1]) box(x + side * 10.6, 5, front + 7, 2.6, 25, 3, { color: TRIM, solid: true });
    box(x, 29.4, front + 7, 27, 3.2, 3.6, { color: TRIM, under: true, solid: true });
    box(x, 0, front + 13, 52, 5, 14, { color: STONE, solid: true });
    stairs(x, 0, front + 31, 0, -1, 11.2, 5, 44, { color: STONE });
    for (const side of [-1, 1]) {
      box(x + side * 31, 0, front + 21, 7, 6, 7, { color: STONE, solid: true });
      box(x + side * 31, 6, front + 21, 4.4, 26, 4.4, { color: TRIM, taper: 1.3, solid: true });
      box(x + side * 31, 32, front + 21, 1.8, 1.4, 1.8, { color: 0xffffff, layer: "glow" });
    }
  }

  function buildStreets() {
    // Trodden earth, laid just over the ground so the streets share the city's reflected light.
    for (let x = WALL.west; x < WALL.east; x += 71) for (let z = WALL.north; z < WALL.south; z += 77.5) {
      quad([x, 0.12, z + 77.5], [x + 71, 0.12, z + 77.5], [x + 71, 0.12, z], [x, 0.12, z], { color: 0xb08a62, layer: "paving" });
    }
    // Blocks between the streets, x by z. The avenue is 26 wide, cross streets 18 to 24, lanes 11.
    const columns = [[-406, -336], [-325, -246], [-235, -153], [-127, -51], [-40, 40], [51, 136]];
    for (const [x0, x1] of columns) {
      block(x0, -6, x1, 58);
      block(x0, 77, x1, x0 === -235 || x0 === -127 ? 124 : 136);
      if (x0 < -260 || x0 >= -20) block(x0 === -40 ? -6 : x0, -140, x0 === -325 ? -274 : x1, -34);
    }
    // Shade cloth across the main street and the bazaar street, tied to the house fronts.
    for (let z = 8; z < 122; z += 15) {
      if ((z > 50 && z < 84) || rng() < 0.2) continue;
      const y = between(13, 14.5), w = between(7, 11), skew = between(-2, 2);
      cloth([AVENUE - 13.6, y, z], [AVENUE - 13.6, y, z + w], [AVENUE + 13.6, y - 0.4, z + w + skew], [AVENUE + 13.6, y - 0.4, z + skew], 1.7, { color: pick(CLOTH) });
    }
    for (let x = -390; x < 125; x += 13) {
      if (Math.abs(x + 4 - AVENUE) < 24 || rng() < 0.35) continue;
      const y = between(12.5, 14), w = between(6, 10);
      cloth([x + w, y, 57.5], [x, y, 57.5], [x, y - 0.3, 77.5], [x + w, y - 0.3, 77.5], 1.5, { color: pick(CLOTH) });
    }
    const stall = (x, z, side) => {
      for (const [a, b] of [[-2.6, 0], [2.6, 0], [-2.6, 3], [2.6, 3]]) box(x + side * b, 0, z + a, 0.24, b ? 6.2 : 7, 0.24, { color: WOOD, wear: 0 });
      const s = [[x, 7, z - 3], [x, 7, z + 3], [x + side * 3.6, 6, z + 3], [x + side * 3.6, 6, z - 3]];
      cloth(...s, 0.35, { color: pick(CLOTH) });
      box(x + side * 1.6, 0, z, 1.9, 2.4, 4.6, { color: WOOD, wear: 0, solid: true });
      for (let i = 0; i < 4; i += 1) lathe(x + side * 1.6 + between(-0.4, 0.4), 2.4, z - 1.7 + i * 1.1, [[0.25, 0], [0.42, 0.45], [0.3, 0.9], [0.16, 1.05], [0.24, 1.2]], 8, { color: pick([0x8a5130, 0x6d3f27, 0xb08455]), wear: 0 });
    };
    for (let z = 12; z < 118; z += 11) for (const side of [-1, 1]) if ((z < 48 || z > 84) && rng() < 0.55) stall(AVENUE + side * 12.4, z, -side);
    for (let i = 0; i < 46; i += 1) { // jars and crates left along the walls
      const x = between(-400, 130), z = 59.4 + (rng() < 0.5 ? 0 : 16.2);
      if (Math.abs(x - AVENUE) < 18) continue;
      if (rng() < 0.5) lathe(x, 0, z, [[0.6, 0], [1.05, 1.1], [0.75, 2.2], [0.45, 2.5], [0.62, 2.8]], 10, { color: pick([0x8a5130, 0x9b6a42]), wear: 0, solid: true });
      else box(x, 0, z, between(1.5, 2.6), between(1.4, 2.8), between(1.5, 2.4), { color: WOOD, wear: 0, yaw: between(-0.3, 0.3), solid: true });
    }
    // Lamps on the avenue and in the plaza before the Residency.
    for (const z of [18, 44, 92, 116, -16]) for (const side of [-1, 1]) {
      box(AVENUE + side * 8.6, 0, z, 0.5, 9, 0.5, { color: METAL, wear: 0, solid: true });
      lathe(AVENUE + side * 8.6, 9, z, [[0.12, 0], [0.42, 0.35], [0.42, 0.9], [0, 1.15]], 10, { color: 0xffffff, layer: "glow" });
      lathe(AVENUE + side * 8.6, 10.1, z, [[0.75, 0], [0, 0.55]], 10, { color: METAL, wear: 0 });
    }
  }

  // A squat orbital lighter on its landing legs, nose to the west.
  function lighter(x, y, z, length) {
    const ring = (t, halfWidth, low, high) => {
      const points = [];
      for (let i = 0; i < 16; i += 1) {
        const a = (i / 16) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        const soft = v => Math.sign(v) * Math.abs(v) ** 0.6;
        points.push([x + t * length, y + (low + high) / 2 + soft(s) * (high - low) / 2, z - soft(c) * halfWidth]);
      }
      return points;
    };
    const hull = { color: 0x6a5f52, wear: 0.35, solid: true };
    loft([ring(0.5, 9, 9, 20), ring(0.46, 12, 7, 24), ring(0.2, 14, 6, 27), ring(-0.12, 14, 6, 26), ring(-0.32, 11, 6.6, 21), ring(-0.45, 6.5, 8, 15.5), ring(-0.5, 2.5, 9.5, 12.5)].reverse(), hull);
    for (const t of [0.33, 0.06, -0.2]) loft([ring(t + 0.014, 14.7, 5.6, 27.6), ring(t - 0.014, 14.7, 5.6, 27.6)].reverse(), { ...hull, color: 0x453d35, solid: false });
    for (const side of [-1, 1]) {
      for (const t of [0.34, -0.24]) {
        box(x + t * length, y, z + side * 13, 5, 1, 5, { color: METAL, wear: 0.3, solid: true });
        box(x + t * length, y + 1, z + side * 12, 2, 10, 2, { color: METAL, wear: 0, solid: true });
      }
      box(x + 0.27 * length, y + 14, z + side * 17.5, length * 0.4, 7, 7, { color: 0x574d42, wear: 0.3, taper: 1, under: true, solid: true });
      box(x - 0.385 * length, y + 14.6, z + side * 7.4, 6, 1.6, 2.4, { color: 0xffffff, layer: "glow" });
    }
    // Loading ramp down from the belly.
    quad([x + 9, y, z + 27], [x + 17, y, z + 27], [x + 17, y + 8.5, z + 12], [x + 9, y + 8.5, z + 12], { color: METAL, wear: 0.4, solid: true, both: true });
    opening(x + 13, y + 8, z + 14, 0, 1, 7.5, 8, { lit: true, trim: METAL });
  }

  function buildLandingField() {
    const { x, z, radius, height } = FIELD;
    lathe(x, -4, z, [[radius + 5, 0], [radius, height + 4], [0, height + 4]], 64, { color: 0x8a725a, solid: true });
    const band = (r0, r1, color) => lathe(x, height + 0.12, z, [[r1, 0], [r0, 0.01]], 64, { color, wear: 0.6 });
    band(radius - 5, radius - 3, 0xc9b184);
    band(radius * 0.5, radius * 0.5 + 1.2, 0xc9b184);
    for (let i = 0; i < 24; i += 1) {
      const a = (i / 24) * Math.PI * 2;
      box(x + Math.cos(a) * (radius - 1.6), height, z + Math.sin(a) * (radius - 1.6), 0.9, 0.8, 0.9, { color: 0xffffff, layer: "glow" });
    }
    // Ramp from the east gate.
    const rampEnd = x - radius + 3;
    const [a, b] = [EAST_GATE - 11, EAST_GATE + 11];
    quad([rampEnd - 26, -0.3, b], [rampEnd, height + 0.05, b], [rampEnd, height + 0.05, a], [rampEnd - 26, -0.3, a], { color: 0x8a725a, solid: true });
    quad([rampEnd - 26, -2, b], [rampEnd, -2, b], [rampEnd, height, b], [rampEnd - 26, -0.3, b], { color: STONE, solid: true });
    quad([rampEnd, -2, a], [rampEnd - 26, -2, a], [rampEnd - 26, -0.3, a], [rampEnd, height, a], { color: STONE, solid: true });
    lighter(x + 24, height, z - 36, 78);

    // Control tower.
    const tx = 192, tz = 62;
    box(tx, -3, tz, 20, 61, 20, { color: STONE, taper: 4.5, solid: true });
    lathe(tx, 58, tz, [[7, 0], [12.5, 4], [12.5, 5]], 24, { color: TRIM, solid: true });
    lathe(tx, 63, tz, [[11.6, 0], [12.4, 4.6]], 24, { color: 0xffffff, layer: "glow", solid: true });
    lathe(tx, 67.6, tz, [[13.4, 0], [13.4, 1.4], [5, 4], [0, 4.4]], 24, { color: TRIM, solid: true });
    box(tx, 71, tz, 0.6, 17, 0.6, { color: METAL, wear: 0 });
    for (const y of [16, 32, 46]) opening(tx + 10 - 4.5 * (y + 3) / 61, y, tz, 1, 0, 1.6, 6, { lit: true });

    // Vaulted hangars facing the field, open at the front.
    for (const hx of [252, 306, 360]) {
      const r = 22, z0 = 84, z1 = 138, n = 14;
      for (const [out, flip] of [[r, false], [r - 2, true]]) {
        for (let i = 0; i < n; i += 1) {
          const at = (k, zz) => { const t = Math.PI * k / n; return [hx + Math.cos(t) * out, Math.sin(t) * out * 1.05 - 0.5, zz]; };
          const p = [at(i, z1), at(i, z0), at(i + 1, z0), at(i + 1, z1)];
          quad(...(flip ? p.reverse() : p), { color: flip ? 0x5f4a39 : 0x9b8062, solid: true });
        }
      }
      for (const zz of [z0, z1]) for (let i = 0; i < n; i += 1) {
        const at = (k, out) => { const t = Math.PI * k / n; return [hx + Math.cos(t) * out, Math.sin(t) * out * 1.05 - 0.5, zz]; };
        quad(at(i, r - 2.4), at(i, r + 0.7), at(i + 1, r + 0.7), at(i + 1, r - 2.4), { color: TRIM, both: true });
      }
      for (let i = 0; i < n; i += 1) { // back wall, filling the vault
        const at = k => { const t = Math.PI * k / n; return [hx + Math.cos(t) * (r - 1), Math.sin(t) * (r - 1) * 1.05 - 0.5, z1 - 1.5]; };
        quad([hx, -0.5, z1 - 1.5], at(i), at(i + 1), [hx, -0.5, z1 - 1.5], { color: STONE, solid: true, both: true });
      }
      for (const u of [-8, 0, 8]) box(hx + u, 15.6, z1 - 12, 4, 0.5, 1.2, { color: 0xffffff, layer: "glow", under: true });
      for (let i = 0; i < 5; i += 1) box(hx + between(-15, 15), 0, z1 - between(7, 20), between(3, 6), between(2.5, 5.5), between(3, 5), { color: pick([METAL, WOOD, 0x6d5a43]), wear: 0.3, solid: true });
    }
    // Water and fuel tanks behind the field.
    for (let i = 0; i < 4; i += 1) lathe(226 + i * 23, -2, -140, [[9, 0], [9, 15], [8, 17.5], [4, 19], [0, 19.4]], 24, { color: i % 2 ? 0x8d7358 : 0x75604b, wear: 0.7, solid: true });
  }

  buildWalls();
  buildResidency();
  buildStreets();
  buildLandingField();

  const glow = createGlowMaterial(), stone = createCityMaterial(site.y);
  const paving = createCityMaterial(site.y);
  Object.assign(paving, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const built = kit.finish(new THREE.Vector3(site.x, site.y, site.z), { stone, paving, glow }, { shadows });
  built.group.name = "Arrakeen";
  return {
    ...built,
    raptorPad: { id: "arrakeen", x: site.x + FIELD.x - 34, z: site.z + FIELD.z + 42, yaw: Math.PI / 2 },
    // Lamps and windows come on as the sun goes down.
    update(sunlight) {
      stone.userData.bounce.value = paving.userData.bounce.value = 0.2 * THREE.MathUtils.smoothstep(sunlight, 0.2, 3.2);
      glow.emissiveIntensity = 0.12 + 2.3 * (1 - THREE.MathUtils.smoothstep(sunlight, 0.3, 1.8));
    },
  };
}
