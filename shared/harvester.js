// The Sandcomb harvester's rules, shared by the server and the page so a solo game and a match
// run the same machine. No rendering here: it rolls to the nearest spice field it can reach
// over sand, rakes it into its hoppers, and says how loud it is being.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GameHarvester = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const LENGTH = 58, WIDTH = 34, DECK = 8.6;
  const SPEED = 5;            // metres a second over sand
  const TURN = 0.35;          // radians a second
  const RAKE_SECONDS = 22;    // to clear one field
  const CAPACITY = 6;         // fields before the hoppers are full
  const RETURN_SECONDS = 45;  // before a lost harvester is replaced
  const FULL_SECONDS = 40;    // full hoppers wait this long to be emptied (stands in for a lift)
  const NOISE_RAKING = 0.9, NOISE_ROLLING = 0.45;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

  function create(x, z, heading = 0) {
    return { x, z, heading, speed: 0, phase: "idle", target: null, rake: 0, fields: 0, fill: 0, lost: 0, home: { x, z, heading } };
  }

  // The nearest live field with a straight run of sand to it.
  // nodes: [{ id, x, z, active, type }]. surface(x, z) is "sand" or "rock".
  function pick(h, nodes, surface) {
    let best = null, bestDistance = Infinity;
    for (const node of nodes) {
      // Blows are too big for it, and the starter fields by each base are left for new players.
      if (!node.active || node.type === "plume" || node.tutorial) continue;
      const distance = Math.hypot(node.x - h.x, node.z - h.z);
      if (distance >= bestDistance) continue;
      let clear = true;
      for (let s = 12; s < distance - 8 && clear; s += 12) {
        const t = s / distance;
        clear = surface(h.x + (node.x - h.x) * t, h.z + (node.z - h.z) * t) === "sand";
      }
      if (clear) { best = node; bestDistance = distance; }
    }
    return best;
  }

  // Advance by dt seconds. Returns { cleared: node id or null, noise: 0..1, returned: bool }.
  function step(h, dt, nodes, surface) {
    const out = { cleared: null, noise: 0, returned: false };
    if (h.phase === "lost") {
      h.lost -= dt;
      if (h.lost <= 0) {
        Object.assign(h, create(h.home.x, h.home.z, h.home.heading));
        out.returned = true;
      }
      return out;
    }
    const target = h.target === null ? null : nodes.find(n => n.id === h.target);
    if (h.fill >= 1) {
      h.phase = "full";
      h.wait = (h.wait || 0) + dt;
      if (h.wait >= FULL_SECONDS) {
        h.fill = 0;
        h.fields = 0;
        h.wait = 0;
      }
    } else if (h.phase === "idle" || h.phase === "full" || !target || !target.active) {
      const next = pick(h, nodes, surface);
      h.target = next ? next.id : null;
      h.phase = next ? "travel" : "idle";
      h.rake = 0;
    }
    let pace = 0;
    if (h.phase === "travel") {
      const node = nodes.find(n => n.id === h.target);
      const dx = node.x - h.x, dz = node.z - h.z;
      // Stop with the comb over the field, not the middle of the hull.
      if (Math.hypot(dx, dz) < LENGTH * 0.5 + 2) h.phase = "rake";
      const turn = wrap(Math.atan2(dx, dz) - h.heading);
      h.heading = wrap(h.heading + clamp(turn, -TURN * dt, TURN * dt));
      // Slow right down for a tight turn so it swings round instead of orbiting the field.
      if (h.phase === "travel") pace = SPEED * clamp(1.2 - Math.abs(turn) * 1.6, 0.12, 1);
    }
    if (h.phase === "rake") {
      pace = 0.6;
      h.rake += dt;
      h.fill = Math.min(1, (h.fields + h.rake / RAKE_SECONDS) / CAPACITY);
      out.noise = NOISE_RAKING;
      if (h.rake >= RAKE_SECONDS) {
        out.cleared = h.target;
        h.fields += 1;
        h.target = null;
        h.phase = "idle";
      }
    }
    h.speed = damp(h.speed, pace, h.phase === "travel" ? 2 : 3, dt);
    const sin = Math.sin(h.heading), cos = Math.cos(h.heading);
    const x = h.x + sin * h.speed * dt, z = h.z + cos * h.speed * dt;
    // It will not climb onto rock.
    if (surface(x + sin * LENGTH * 0.5, z + cos * LENGTH * 0.5) === "sand") {
      h.x = x;
      h.z = z;
    } else {
      h.speed = 0;
      if (h.phase === "travel") { h.phase = "idle"; h.target = null; }
    }
    if (!out.noise && h.speed > 0.5) out.noise = NOISE_ROLLING;
    return out;
  }

  // A worm that surfaces under it takes it. A replacement arrives later at its start point.
  function lose(h) {
    h.phase = "lost";
    h.lost = RETURN_SECONDS;
    h.speed = 0;
    h.target = null;
  }

  // Is this point on board? Used to treat the deck as off the sand.
  function aboard(h, x, z, margin = 0) {
    if (h.phase === "lost") return false;
    const dx = x - h.x, dz = z - h.z;
    const sin = Math.sin(h.heading), cos = Math.cos(h.heading);
    const along = dx * sin + dz * cos, across = dx * cos - dz * sin;
    return Math.abs(along) <= LENGTH * 0.5 + margin && Math.abs(across) <= WIDTH * 0.5 + margin;
  }

  // What everyone needs to draw it.
  function view(h) {
    return { x: h.x, z: h.z, heading: h.heading, speed: h.speed, phase: h.phase, fill: h.fill, target: h.target };
  }

  // Where it starts: a little way off the live field nearest the middle of the map.
  function start(nodes, surface) {
    let best = null, bestDistance = Infinity;
    for (const node of nodes) {
      if (node.type === "plume" || node.tutorial) continue;
      const distance = Math.hypot(node.x, node.z);
      if (distance < bestDistance) { best = node; bestDistance = distance; }
    }
    if (!best) return create(0, 0);
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2;
      const x = best.x + Math.sin(a) * 90, z = best.z + Math.cos(a) * 90;
      let clear = true;
      for (let s = 0; s <= 90 && clear; s += 10) clear = surface(x - Math.sin(a) * s, z - Math.cos(a) * s) === "sand";
      if (clear) return create(x, z, a + Math.PI);
    }
    return create(best.x, best.z + 60, Math.PI);
  }

  return { LENGTH, WIDTH, DECK, SPEED, RAKE_SECONDS, CAPACITY, RETURN_SECONDS, FULL_SECONDS, create, start, pick, step, lose, aboard, view };
});
