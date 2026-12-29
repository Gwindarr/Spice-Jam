import * as THREE from "three";

// Each lane uses metres across and along the channel from the patrol launch.
// Both the coastline and the pursuer use the same chart as the pirate.
export const raids = {
  skiff: {
    name: "Pirate skiff",
    region: "East Narrows",
    cargo: "fuel cells",
    speed: 51,
    hits: 9,
    radius: 5.4,
    weave: 16,
    reload: 2.65,
    damage: 42,
    origin: [3100, 1720],
    yaw: 0,
    lane: [
      [25, 485],
      [156, 680],
      [190, 858],
      [-32, 1100],
      [-185, 1210],
      [-258, 1460],
      [-85, 1660],
      [198, 1780],
      [325, 2020],
      [264, 2260],
      [12, 2380],
      [-192, 2590],
      [-220, 2890],
      [18, 3130],
      [332, 3240],
      [470, 3500],
      [310, 3900],
    ],
  },
  corsair: {
    name: "Armoured corsair",
    region: "North Sound",
    cargo: "turbine parts",
    speed: 41,
    hits: 18,
    radius: 7.3,
    weave: 6,
    reload: 1.9,
    damage: 56,
    origin: [-1860, -3200],
    yaw: -Math.PI / 2,
    lane: [
      [-20, 700],
      [-190, 1020],
      [-80, 1390],
      [205, 1700],
      [320, 1990],
      [168, 2250],
      [-180, 2370],
      [-402, 2590],
      [-473, 2940],
      [-290, 3230],
      [22, 3380],
      [164, 3700],
      [70, 4050],
    ],
  },
  air: {
    name: "Air raider",
    region: "West Spires",
    cargo: "medical supplies",
    speed: 62,
    hits: 11,
    radius: 5.8,
    weave: 22,
    reload: 2.3,
    damage: 44,
    origin: [-3140, 1830],
    yaw: 0,
    lane: [
      [-42, 540],
      [-225, 770],
      [-290, 1010],
      [-96, 1230],
      [187, 1370],
      [298, 1620],
      [136, 1890],
      [-132, 2010],
      [-224, 2190],
      [-45, 2460],
      [334, 2690],
      [385, 2940],
      [186, 3170],
      [-218, 3380],
      [-310, 3630],
      [-216, 4010],
    ],
  },
};

export function chartPoint(spec, across, along, y = 2) {
  const c = Math.cos(spec.yaw),
    s = Math.sin(spec.yaw);
  return new THREE.Vector3(spec.origin[0] + c * across - s * along, y, spec.origin[1] - s * across - c * along);
}

export function escapeRoute(kind, boat = false) {
  const spec = raids[kind];
  const route = new THREE.CatmullRomCurve3(
    spec.lane.map(([x, z], i) => {
      const height = kind !== "air" ? 2 : boat ? 30 + 11 * Math.sin(i * 1.9) : 68 + 36 * Math.sin(i * 1.9);
      return chartPoint(spec, x, z, height);
    })
  );
  route.arcLengthDivisions = 800;
  return route;
}

// Flank the bends with headlands and rock stacks. Keep the channel open
// through its whole curve, including room for the raiders to weave.
export function buildCoasts(island, random) {
  for (const [kind, spec] of Object.entries(raids)) {
    const route = escapeRoute(kind);
    const midline = route.getSpacedPoints(190);
    const north = kind === "corsair",
      west = kind === "air";
    const line = [[0, 0], ...spec.lane];
    for (let i = 0; i < line.length; i++) {
      const [across, along] = line[i];
      for (const side of [-1, 1]) {
        const w = (north ? 175 : west ? 60 : 98) * (0.65 + random() * 0.65);
        const d = (north ? 225 : west ? 93 : 126) * (0.75 + random() * 0.6);
        const h = (north ? 185 : west ? 130 : 52) + random() * (north ? 195 : west ? 175 : 115);
        const p = chartPoint(spec, across + side * (w + 110 + random() * 140), along + random() * 115 - 40);
        const gap = Math.min(...midline.map((q) => Math.hypot(p.x - q.x, p.z - q.z)));
        const k = Math.min(1, (gap - 64) / (1.3 * Math.max(w, d)));
        if (k > 0.22) island(p.x, p.z, (north ? d : w) * k, (north ? w : d) * k, h * Math.sqrt(k));
        if (i === 0 || gap < 110 || random() > 0.68) continue;
        const stack = chartPoint(spec, across + side * 94, along);
        if (midline.every((q) => Math.hypot(stack.x - q.x, stack.z - q.z) > 76))
          island(stack.x, stack.z, 23, 26, west ? 135 : 40 + random() * 42);
      }
    }
  }
  // Sheltered southern coves and the outlying islands beyond the lanes.
  for (let i = 0; i < 50; i++) {
    const a = ((i + 0.45 * random()) * Math.PI) / 25;
    const r = Math.cos(a) > 0.72 ? 2800 + random() * 1400 : 4200 + random() * 330;
    const x = r * Math.sin(a),
      z = r * Math.cos(a);
    if (
      (Math.abs(x) > 2470 && Math.abs(z) < 2480 && Math.abs(x) < 4000) ||
      (z < -2450 && z > -4020 && Math.abs(x) < 2500)
    )
      continue;
    island(x, z, 95 + random() * 162, 90 + random() * 145, 50 + random() * 225);
  }
}
