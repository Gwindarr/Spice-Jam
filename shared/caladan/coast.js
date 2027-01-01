import * as THREE from "three";
import { CALADAN } from "./locations.js";

export const sailingRadius = CALADAN.radius;
export const shelteredRadius = 4700;
export const westLaunch = { x: -6650, z: 3200 };

// The sound runs north between two long ridges. Leave room for the boat
// to slide out of a turn at speed. The islands at the forks can be passed
// on either side. Nothing locks the player to this line.
export function westernSound(shortcut = false) {
  const bends = [
    [0, 0],
    [0, 270],
    [45, 490],
    [215, 720],
    [230, 895],
    [shortcut ? -30 : -95, 1220],
    [shortcut ? 8 : -205, 1470],
    [shortcut ? 5 : -115, 1710],
    [110, 1930],
    [145, 2210],
    [-10, 2470],
    [-350, 2680],
    [-420, 2950],
    [-240, 3140],
    [100, 3260],
    [shortcut ? 265 : 240, 3510],
    [shortcut ? 365 : 155, 3770],
    [shortcut ? -5 : -80, 4130],
    [-50, 4490],
    [235, 4720],
    [420, 4970],
    [290, 5230],
    [80, 5500],
    [80, 5960],
  ];
  const line = new THREE.CatmullRomCurve3(
    bends.map(([x, distance]) => new THREE.Vector3(westLaunch.x + x, 0, westLaunch.z - distance))
  );
  line.arcLengthDivisions = 900;
  return line;
}

export function buildOuterCoast(island, mulberry32) {
  const random = mulberry32(0x5ea5);
  const sound = westernSound();
  const length = sound.getLength();
  const samples = Math.ceil(length / 10);
  const channels = [...sound.getSpacedPoints(samples), ...westernSound(true).getSpacedPoints(samples)];
  for (const side of [-1, 1]) {
    for (let s = 0; s < length; s += 135 + random() * 94) {
      const progress = s / length;
      const pt = sound.getPointAt(progress);
      const dir = sound.getTangentAt(progress);
      const along = westLaunch.z - pt.z;
      // Alternate sheltered cuts, broad basins and exits to open water.
      if (side === -1 && along > 2350 && along < 2890) continue;
      if (side === 1 && along > 4350 && along < 4950) continue;
      const fork = Math.abs(along - 1480) < 300 || Math.abs(along - 3800) < 330;
      const gap = fork ? 205 : along > 5150 ? 165 : 75 + random() * 60;
      const offset = side * (gap + 195);
      const x = pt.x - dir.z * offset,
        z = pt.z + dir.x * offset;
      // Check against the whole line so a promontory cannot seal the next bend.
      let room = 235;
      for (const p of channels) room = Math.min(room, (Math.hypot(x - p.x, z - p.z) - 42) / 1.32);
      if (room < 45) continue;
      island(x, z, room, room, 92 + random() * (side < 0 ? 315 : 160));
    }
  }
  // A pair of needles at the entrance, then two split channels.
  for (const [x, along, w, d, h] of [
    [-95, 285, 35, 40, 132],
    [98, 310, 29, 37, 85],
    [-110, 1470, 43, 69, 170],
    [245, 3780, 37, 68, 121],
    [194, 5510, 41, 48, 237],
    [-69, 5670, 58, 61, 139],
  ])
    island(westLaunch.x + x, westLaunch.z - along, w, d, h);

  // Broken ice ridges in the north, low wooded islands to the east,
  // and scattered crags across the southern approaches. Leave sea room
  // between groups and keep the original patrol lanes clear.
  for (const [cx, cz, count, width, depth, height] of [
    [-5110, -4930, 11, 275, 420, 395],
    [-2400, -7240, 12, 390, 265, 480],
    [1550, -6620, 14, 240, 470, 360],
    [5220, -5330, 9, 310, 180, 265],
    [6800, -2080, 14, 240, 250, 106],
    [7730, 1440, 11, 235, 330, 82],
    [5130, 3780, 13, 170, 265, 161],
    [2850, 6960, 9, 260, 240, 195],
    [-960, 6360, 11, 145, 155, 241],
    [-4710, 5930, 12, 165, 275, 280],
  ]) {
    const angle = Math.atan2(cz, cx);
    for (let j = 0; j < count; j++) {
      const a = angle + ((j + random() * 0.55) / count - 0.5) * 0.39;
      const r = Math.hypot(cx, cz) + (random() - 0.5) * 1440;
      const scale = 0.42 + random() * 0.66;
      island(r * Math.cos(a), r * Math.sin(a), scale * width, scale * depth, height * (0.32 + random() * 0.68));
    }
  }
}

export function outerRegion(x, z) {
  if (Math.hypot(x, z) < shelteredRadius) return null;
  if (x < -5400 && Math.abs(z) < 3600) return "West Sound";
  if (z < -4000) return "Frost Reaches";
  if (x > 4000) return "Green Isles";
  if (z > 4000) return "South Spires";
  return "Open Sea";
}
