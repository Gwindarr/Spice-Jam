// Wind-blown sand traces the rising air before the pilot reaches it.
// Reuse the desert dust shader, but move these grains along curved paths.
import * as THREE from "three";
import { RIDGE_FETCH, sampleWindwardFace } from "../world/arrakis/ridge-lift.js";

const STEP = 48;
const RANGE = 420;

export function createRidgeSand(scene, material, terrain, wind, mobile) {
  // Preserve the same visible faces on phones, with fewer grains per stream.
  const grains = mobile ? 42 : 96;
  const maxStreams = 34;
  const capacity = grains * maxStreams;
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3);
  const sizeAlpha = new THREE.BufferAttribute(new Float32Array(capacity * 2), 2);
  geometry.setAttribute("position", position.setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute("aSizeAlpha", sizeAlpha.setUsage(THREE.DynamicDrawUsage));
  const sand = new THREE.Points(geometry, material);
  sand.name = "Ridge sand";
  sand.frustumCulled = false;
  sand.renderOrder = 20;
  scene.add(sand);

  // Keep the sources fixed in world space across terrain tile changes.
  const sources = [], face = {};
  let column, row, atlas;
  function survey(cx, cz) {
    column = cx;
    row = cz;
    atlas = terrain.atlas;
    sources.length = 0;
    const radius = Math.ceil(RANGE / STEP);
    if ((Math.max(Math.abs(cx), Math.abs(cz)) + radius) * STEP < GameWorld.Atlas.CORE / 2) return;
    for (let j = cz - radius; j <= cz + radius; j++) {
      for (let i = cx - radius; i <= cx + radius; i++) {
        const x = i * STEP, z = j * STEP;
        sampleWindwardFace(terrain, wind, x, z, face);
        if (face.strength < 0.2) continue;
        const distance = Math.hypot(x - cx * STEP, z - cz * STEP);
        sources.push({ x, z, ...face, distance, phase: i * 13.47 + j * 4.71 });
      }
    }
    sources.sort((a, b) => a.distance - b.distance);
  }

  let flow = 0;
  return (pilot, eye, gust, dt) => {
    const cx = Math.round(pilot.x / STEP), cz = Math.round(pilot.z / STEP);
    if (cx !== column || cz !== row || atlas !== terrain.atlas) survey(cx, cz);
    flow += dt * (0.075 + 0.07 * gust);
    // When the particle budget is full, fade before the last visible source.
    const range = Math.min(RANGE, sources[maxStreams]?.distance ?? RANGE);
    let count = 0;
    for (const source of sources) {
      if (count === capacity) break;
      const { x, z, height, foot, phase, strength } = source;
      const distance = Math.hypot(x - pilot.x, z - pilot.z);
      if (distance >= range) continue;
      const opacity = strength * gust * (1 - THREE.MathUtils.smoothstep(distance, range * 0.72, range));
      const age = flow * (1 + 0.23 * Math.sin(phase)) + Math.abs(phase);
      for (let i = 0; i < grains; i++) {
        const t = (age + i / grains) % 1;
        const seed = phase + i * 2.39;
        const width = (i % 4 ? 0.8 : 4) + 2.6 * t;
        // Start at the foot, billow up the face, then peel over the lip.
        const drift = RIDGE_FETCH * (0.26 * t + 0.89 * t ** 5) + width * Math.cos(seed);
        const curl = Math.sin(t * 8 + phase + flow * 4);
        const across = 9 * curl + width * Math.sin(seed * 4);
        const px = x + (drift - RIDGE_FETCH) * wind.x - across * wind.y;
        const py = foot + t * (height - foot + 40) + 1.3 * Math.sin(seed * 3);
        const pz = z + (drift - RIDGE_FETCH) * wind.y + across * wind.x;
        position.setXYZ(count, px, py, pz);
        // Fade from a distant veil to fine grains as the camera enters it.
        const d2 = (px - eye.x) ** 2 + (py - eye.y) ** 2 + (pz - eye.z) ** 2;
        const scale = 0.28 + 0.72 * THREE.MathUtils.smoothstep(d2, 10 ** 2, 130 ** 2);
        const billow = 0.84 + 0.16 * Math.sin(t * 27 + phase - flow * 7);
        const size = (i % 4 ? 6 + 11 * t : 2.8) * billow * scale;
        const alpha = opacity * Math.sin(Math.PI * t) * (mobile ? 0.36 : 0.16) * scale;
        sizeAlpha.setXY(count++, size, alpha);
      }
    }
    geometry.setDrawRange(0, count);
    sand.visible = count > 0;
    if (!count) return;
    position.needsUpdate = sizeAlpha.needsUpdate = true;
  };
}
