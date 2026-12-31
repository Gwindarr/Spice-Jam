// Radial falloff for hot points that should stay round from every view.
import * as THREE from "three";

export function makeGlow() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [r, a] of [[0, 1], [0.16, 0.78], [0.36, 0.32], [0.68, 0.058], [1, 0]]) {
    gradient.addColorStop(r, `rgba(255,255,255,${a})`);
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

let map;
export function glowSprite(color) {
  map ??= makeGlow();
  return new THREE.Sprite(new THREE.SpriteMaterial({
    map, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
}
