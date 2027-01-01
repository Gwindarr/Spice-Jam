// A shaded relief map of the same height field used under the player's feet.
// Use a separate atlas cache so surveying the world cannot evict active sectors.
const { Atlas } = GameWorld;
const palette = Atlas.REGIONS.map(({ color }) => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)));
const side = 640;
const metres = Atlas.SIZE / side;

export function drawRelief(canvas, terrain) {
  const ctx = canvas.getContext("2d");
  canvas.width = canvas.height = side;
  const image = ctx.createImageData(side, side);
  const previous = new Float32Array(side);
  const surface = {};
  const random = GameWorld.mulberry32(terrain.atlas.seed);
  for (let j = 0; j < side; j++) {
    const z = (j + 0.5 - side / 2) * metres;
    let west = 0, horizon = -Infinity;
    const patches = terrain.rockPatches.filter(p => Math.abs(p.z - z) < p.radius);
    for (let i = 0; i < side; i++) {
      const x = (i + 0.5 - side / 2) * metres;
      let y = GameWorld.duneHeight(terrain, x, z, surface);
      for (const p of patches) {
        if (Math.abs(p.x - x) > p.radius) continue;
        const d = Math.hypot(p.x - x, p.z - z);
        if (d < p.radius) {
          const top = GameWorld.duneHeight(terrain, p.x, p.z) + p.rise;
          y = Math.max(y, GameWorld.patchHeight(p, d, top, y));
        }
      }
      const dx = i ? (y - west) / metres : 0;
      const dz = j ? (y - previous[i]) / metres : 0;
      const contour = (i && Math.floor(y / 15) !== Math.floor(west / 15)) ||
        (j && Math.floor(y / 15) !== Math.floor(previous[i] / 15));
      horizon = Math.max(y, horizon - 0.34 * metres);
      const light = (0.72 + 0.86 * dx + 0.47 * dz) / Math.sqrt(1 + dx * dx + dz * dz);
      const shade = Math.max(0.24, Math.min(1.38, light + 0.22 - Math.min(0.29, (horizon - y) / 60)
        + 0.055 * (random() - 0.5) - (contour ? 0.08 : 0)));
      const { wall, salt, bled, erg } = surface;
      const index = 4 * (j * side + i);
      for (let c = 0; c < 3; c++) {
        const color = palette[0][c] * (1 - wall - salt - bled - erg)
          + palette[1][c] * bled + palette[2][c] * wall + palette[3][c] * salt + palette[4][c] * erg;
        image.data[index + c] = 12 + color * shade + y * 0.24;
      }
      image.data[index + 3] = 255;
      west = y;
      previous[i] = y;
    }
  }
  ctx.putImageData(image, 0, 0);
  ctx.strokeStyle = "rgba(59,30,12,0.23)";
  ctx.beginPath();
  for (let i = 0.5; i < side; i += 1000 / metres) {
    ctx.moveTo(i, 0); ctx.lineTo(i, side);
    ctx.moveTo(0, i); ctx.lineTo(side, i);
  }
  ctx.stroke();
  ctx.setLineDash([5, 6]);
  ctx.strokeStyle = "rgba(255,248,211,0.78)";
  const core = Atlas.CORE / metres;
  ctx.strokeRect((side - core) / 2, (side - core) / 2, core, core);
}
