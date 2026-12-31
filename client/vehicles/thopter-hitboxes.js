// Shared by the server, solo simulation and gunsight. Coordinates are in
// model units about the group origin, +Z forward. Wings flex outside the hull.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("../../tuning"));
  else root.ThopterHitboxes = factory(root.GameTuning);
})(globalThis, function (Tuning) {
  "use strict";
  function box(name, x, y, z, halfX, halfY, halfZ, weak = false) {
    return { name, center: [x, y, z], half: [halfX, halfY, halfZ], weak };
  }
  function dragonfly(solo) {
    return [
      box("Cockpit", 0, .04, 3.27, .89, .76, 1.12),
      box("Hull", 0, .1, .84, 1.12, .95, 1.31),
      box("Tail", 0, .06, solo ? -2.75 : -3.63, .29, .35, solo ? 1.1 : 1.98),
      // The narrow tail hides the middle of the engine bay from dead aft.
      box("Engine bay", 0, 0, -1.06, 1.05, .74, .59, true),
    ];
  }
  const raptor = [
    box("Cockpit", 0, .02, 3.16, .76, .66, 1.56),
    box("Hull", 0, -.03, .15, 1.22, .93, 1.45),
    box("Tail", 0, .1, -3.02, .48, .45, 1.72),
  ];
  for (const side of [-1, 1]) {
    raptor.push(box("Engine pod", side * 1.9, -.2, -2.7, .46, .46, .85),
      box("Exhaust", side * 1.9, -.2, -3.8, .32, .32, .25, true));
  }
  const profiles = { raptor, dragonfly: dragonfly(false), solo: dragonfly(true) };

  // Sweep the whole segment in local axes. Keep distances in world metres.
  function contact(origin, d, range, target) {
    const { hull, yaw = 0 } = target;
    const size = Tuning.thopterScale * hull.frame.size;
    const x = origin.x - target.x, y = origin.y - (target.bodyY ?? target.y), z = origin.z - target.z;
    if (x*x + y*y + z*z > (range + 6 * size) ** 2) return null;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const start = [x * cos - z * sin, y, x * sin + z * cos];
    const ray = [d.x * cos - d.z * sin, d.y, d.x * sin + d.z * cos];
    if (hull.shield?.active) {
      // Match the visible field ellipsoid. There are no weak spots through it.
      let a = 0, b = 0, c = -1;
      for (let i = 0; i < 3; i++) {
        const r = field[i] * size;
        a += ray[i] ** 2 / (r*r);
        b += ray[i] * start[i] / (r*r);
        c += start[i] ** 2 / (r*r);
      }
      const disc = b*b - a*c;
      if (disc < 0 || (b > 0 && c > 0)) return null;
      const distance = Math.max(0, (-b - Math.sqrt(disc)) / a);
      return distance <= range ? { distance, name: "Shield" } : null;
    }
    let best = null;
    for (const part of hull.frame.parts) {
      let enter = 0, exit = range;
      for (let i = 0; i < 3 && enter <= exit; i++) {
        const offset = part.center[i] * size - start[i], half = part.half[i] * size;
        if (Math.abs(ray[i]) < 1e-9) {
          if (Math.abs(offset) > half) exit = -1;
          continue;
        }
        const center = offset / ray[i], radius = half / Math.abs(ray[i]);
        enter = Math.max(enter, center - radius);
        exit = Math.min(exit, center + radius);
      }
      if (enter <= exit && (!best || enter < best.distance)) {
        best = { distance: enter, name: part.name, weak: part.weak };
      }
    }
    return best;
  }
  const field = [3.9, 2.15, 5.95];
  return { profiles, contact, field };
});
