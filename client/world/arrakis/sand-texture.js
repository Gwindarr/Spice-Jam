import * as THREE from "three";

// One seamless patch, generated once and filtered by the GPU. RG store the
// slope along/across the wind, B is the height and A is independent grain.
export function createSandTextures() {
  const size = 512;
  const tau = 2 * Math.PI;
  const heights = new Float32Array(size * size);
  const pixels = new Uint8Array(size * size * 4);
  const random = GameWorld.mulberry32(0x5a4d);
  for (let y = 0; y < size; y++) {
    const v = tau * y / size;
    for (let x = 0; x < size; x++) {
      const u = tau * x / size;
      // Integer frequencies keep both axes periodic. Cross-fading two
      // slightly different wave counts makes ripples fork and rejoin.
      const sweep = 2.3 * Math.sin(u + 2 * v) + 1.3 * Math.sin(3 * u - 3 * v)
        + 0.63 * Math.sin(2 * u + 7 * v) + 0.24 * Math.sin(5 * u - 13 * v);
      const phase = 20 * u + sweep + 0.11 * Math.sin(8 * u + 27 * v);
      const weight = 0.5 + 0.5 * Math.sin(3 * v + Math.sin(2 * u - v));
      const wave = Math.cos(phase) * weight + Math.cos(phase + 3 * u - 2 * v) * (1 - weight);
      const h = 0.5 + 0.5 * wave;
      heights[y * size + x] = h * h;
    }
  }
  // Encode a 4 cm peak-to-trough height over a 12 m patch.
  const scale = 127 * 0.04 * size / (2 * 12);
  const height = (x, y) => heights[((y + size) % size) * size + (x + size) % size];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = 4 * (y * size + x);
      pixels[i] = Math.round(128 + (height(x + 1, y) - height(x - 1, y)) * scale);
      pixels[i + 1] = Math.round(128 + (height(x, y + 1) - height(x, y - 1)) * scale);
      pixels[i + 2] = Math.round(heights[i / 4] * 255);
      pixels[i + 3] = Math.floor(random() * 256);
    }
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 2;
  texture.needsUpdate = true;
  // A small, single-channel lattice keeps large-scale noise samples cheap.
  const values = Uint8Array.from({ length: 128 * 128 }, () => random() * 256);
  const noise = new THREE.DataTexture(values, 128, 128, THREE.RedFormat);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = noise.minFilter = THREE.LinearFilter;
  noise.needsUpdate = true;
  return { ripple: texture, noise };
}
