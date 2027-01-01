// Local +Z is forward. The moored skiff uses the same sections for footing
// as the hull mesh, including the narrow bow and the rise of the foredeck.
export const sections = [
  [-9, 3.2, 1.2],
  [-3, 3.55, 1.4],
  [3.8, 3.35, 1.6],
  [7.5, 2.3, 2.1],
  [10, 0.12, 2.65],
];
export const cabinRoof = { y: 3.64, width: 4.8, height: 0.36, length: 5.4 };

export function skiffDeck(x, z) {
  if (Math.abs(x) <= cabinRoof.width / 2 && Math.abs(z - 1) <= cabinRoof.length / 2)
    return cabinRoof.y + cabinRoof.height / 2;
  for (let i = 1; i < sections.length; i++) {
    const [aft, w, h] = sections[i - 1], [fore, width, height] = sections[i];
    if (z < aft || z > fore) continue;
    const t = (z - aft) / (fore - aft);
    if (Math.abs(x) <= w + (width - w) * t) return h + (height - h) * t;
  }
  return -Infinity;
}
