// Shared between the server and solo play. All positions are in world units, time in seconds.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("../tuning"), require("../world"));
  else root.ThopterKit = factory(root.GameTuning, root.GameWorld);
})(globalThis, function (Tuning, World) {
  "use strict";
  const rounds = 192;
  const weapons = {
    missile: { name: "Missiles", capacity: 6, mountKg: 52, roundKg: 32, drag: 0.25, interval: 1.25, hull: 84, foot: 80, radius: 21, life: 3.2, velocity: 188 },
    lasgun: { name: "Lasgun", capacity: 18, mountKg: 122, roundKg: 0.7, drag: 0.12, interval: 0.42, hull: 42, foot: 55, radius: 0, life: 0 },
    mine: { name: "Mines", capacity: 5, mountKg: 27, roundKg: 14, drag: 0.08, interval: 1.5, hull: 120, foot: 95, radius: 27, life: 40, armTime: 0.9 },
    scout: { name: "Guns only", capacity: 0, mountKg: 0, roundKg: 0, drag: 0 },
    cargo: { name: "Cargo", capacity: 0, mountKg: 38, roundKg: 0, drag: 0.12 },
    transport: { name: "Transport", capacity: 0, mountKg: 45, roundKg: 0, drag: 0.08 },
  };
  const choices = Object.keys(weapons);
  // Each bay fits one passenger seat or one full spice bag. The pilot sits up front.
  const bays = (model, thumper = false) => model === "raptor" ? (thumper ? 2 : 3) : model === "dragonfly" ? 1 : 0;
  const hold = (model, thumper) => bays(model, thumper) * Tuning.spiceMaxCarry;
  const thumperKg = 65;
  function canFitThumper(craft) {
    return craft.thumperRack && craft.cargo <= hold(craft.pad.model, true) && craft.passengers.length <= bays(craft.pad.model, true);
  }
  function refitBlocked(craft, weapon) {
    if (craft.weapon === weapon) return "";
    if (craft.cargo) return "Deliver spice to a home pad before refitting";
    if (craft.passengers?.length) return "Passengers must disembark before refitting";
    return "";
  }
  function load(craft, player) {
    if (craft.weapon !== "cargo" || craft.mode !== "landed" || !player.spiceCarry) return 0;
    const amount = Math.min(hold(craft.pad.model, craft.thumper) - craft.cargo, player.spiceCarry);
    if (amount <= 0) return 0;
    const plume = Math.min(player.plumeCarry || 0, amount);
    player.spiceCarry -= amount;
    if (plume) player.plumeCarry -= plume;
    craft.cargo += amount;
    craft.plumeCargo += plume;
    return amount;
  }
  const city = World.CONFIG.arrakeen;
  const field = { x: city.x + city.field.x, y: city.y + city.field.height, z: city.z + city.field.z };
  function atField(p) {
    return Math.abs(p.y - field.y) <= 2 && Math.hypot(p.x - field.x, p.z - field.z) < city.field.radius;
  }
  // Game masses in kg. Reference mass includes pilot, full fuel and gun belts.
  // Fixed wing area: induced hover power scales with mass^1.5, drag power with speed^3.
  function performance(craft) {
    const dragonfly = craft.pad.model === "dragonfly";
    const ref = dragonfly ? 1250 : 1750;
    const w = weapons[craft.weapon];
    const load = w.mountKg + w.roundKg * craft.payload + (craft.thumper ? thumperKg : 0)
      + (craft.cargo + (craft.bags || 0)) * 10 + craft.passengers.length * 95;
    const kg = ref + load - (100 - craft.fuel) * (dragonfly ? 1.1 : 1.6) - (rounds - craft.ammo) * 0.14;
    const lift = (kg / ref) ** 1.5;
    const drag = 1 + w.drag + (craft.thumper ? 0.04 : 0);
    // At clean top speed 34% of the available power supports the aircraft.
    const speed = Math.cbrt(Math.max(0.1, 1 - 0.34 * lift) / (0.66 * drag));
    const share = craft.mode === "hover" ? 1 : craft.mode === "jet" ? 0.34 : 0.55;
    return { kg, load, response: ref / kg, burn: share * lift + (1 - share) * drag,
      cruise: speed * (dragonfly ? 52 : 58), boost: speed * (dragonfly ? 94 : 108) };
  }
  function supplies(model) {
    if (model !== "raptor" && model !== "dragonfly") return {};
    const weapon = model === "raptor" ? "missile" : "lasgun";
    return { weapon, ammo: rounds, payload: weapons[weapon].capacity, fuel: 100, cargo: 0, bags: 0, plumeCargo: 0, passengers: [], thumper: false };
  }
  function service(craft, weapon = craft.weapon) {
    if (!craft.armed || !choices.includes(weapon) || refitBlocked(craft, weapon)) return false;
    const payload = weapons[weapon].capacity;
    if (craft.weapon === weapon && craft.ammo === rounds && craft.fuel === 100 && craft.payload === payload) return false;
    Object.assign(craft, { weapon, ammo: rounds, payload, fuel: 100, heat: 0, jammed: false });
    return true;
  }
  function padAt(position, pads, team) {
    return pads.find(p => p.model !== "lighter" && p.id !== "arrakeen" && (!team || p.id === team || p.id === team + "-dragonfly")
      && Math.hypot(position.x - p.x, position.z - p.z) <= Tuning.raptorRearmRange);
  }
  function burn(craft, dt) {
    if (!craft.armed || craft.mode === "landed") return;
    const rate = craft.mode === "jet" ? 1.1 : craft.mode === "hover" ? 0.3 : 0.43;
    craft.fuel = Math.max(0, craft.fuel - rate * performance(craft).burn * dt);
  }

  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  function lock(origin, d, targets, source) {
    let best = null, score = 0.987;
    for (const t of targets) {
      if (!t.hull || t.id === source) continue;
      const r = distance(t, origin);
      if (r < 1 || r > 510) continue;
      const dot = ((t.x - origin.x) * d.x + (t.y - origin.y) * d.y + (t.z - origin.z) * d.z) / r;
      if (dot > score) { best = t; score = dot; }
    }
    return best;
  }

  function launch(craft, direction, targets, id) {
    const offset = craft.weapon === "mine" ? -13 : Tuning.raptorGunForward;
    const p = {
      id, kind: craft.weapon, source: craft.id, owner: craft.occupant, age: 0,
      x: craft.x + Math.sin(craft.yaw) * offset, y: craft.y + Tuning.raptorGunHeight,
      z: craft.z + Math.cos(craft.yaw) * offset, d: { x: direction.x, y: direction.y, z: direction.z },
    };
    if (p.kind === "missile") p.lock = lock(p, p.d, targets, p.source)?.id;
    return p;
  }

  // Aircraft are represented by three overlapping spheres along the fuselage.
  function trace(p, length, targets, groundAt, obstacle) {
    const { d } = p;
    let reach = length, blocked = false, hit = null;
    const rock = obstacle?.(p, d, length);
    if (rock != null && rock <= reach) { reach = rock; blocked = true; }
    for (let i = 0; i < reach; i += 3) {
      const s = Math.min(reach, i + 3);
      if (p.y + d.y * s <= groundAt(p.x + d.x * s, p.z + d.z * s)) {
        reach = s;
        blocked = true;
        break;
      }
    }
    for (const t of targets) {
      if (t.id === p.source || t.id === p.owner) continue;
      const radius = t.hull ? 5.2 : 2.2;
      for (const along of t.hull ? [-6, 0, 6] : [0]) {
        const x = t.x + (along && Math.sin(t.yaw) * along) - p.x;
        const y = t.y - p.y;
        const z = t.z + (along && Math.cos(t.yaw) * along) - p.z;
        const dot = x * d.x + y * d.y + z * d.z;
        const disc = radius * radius - (x * x + y * y + z * z - dot * dot);
        if (disc < 0 || dot < -radius) continue;
        const s = Math.max(0, dot - Math.sqrt(disc));
        if (s <= reach && dot + Math.sqrt(disc) >= 0) { reach = s; hit = t; }
      }
    }
    p.x += d.x * reach;
    p.y += d.y * reach;
    p.z += d.z * reach;
    return { hit, blocked };
  }

  // A missile can lose a target in a sharp break. Mines hang where they were released.
  function guide(p, dt, targets) {
    const t = p.lock && targets.find(o => o.id === p.lock);
    if (!t) return;
    const r = Math.max(0.001, distance(t, p)), d = p.d;
    const x = (t.x - p.x) / r, y = (t.y - p.y) / r, z = (t.z - p.z) / r;
    const dot = d.x * x + d.y * y + d.z * z;
    if (dot < 0.35) { p.lock = null; return; }
    const k = Math.min(1, 2.1 * dt / Math.max(0.001, Math.acos(Math.min(1, dot))));
    d.x += (x - d.x) * k;
    d.y += (y - d.y) * k;
    d.z += (z - d.z) * k;
    const norm = Math.hypot(d.x, d.y, d.z);
    d.x /= norm; d.y /= norm; d.z /= norm;
  }

  // Returns null while in flight, otherwise an impact or a silent expiry.
  function advance(p, dt, targets, groundAt, obstacle) {
    const kit = weapons[p.kind];
    p.age += dt;
    if (p.kind === "mine") {
      if (p.age >= kit.life) return { expired: true };
      if (p.age < kit.armTime) return null;
      const hit = targets.find(t => t.id !== p.source && t.id !== p.owner && distance(p, t) < (t.hull ? 16 : 10));
      return hit ? { hit } : null;
    }
    if (p.kind === "lasgun") return trace(p, 510, targets, groundAt, obstacle);
    guide(p, dt, targets);
    const impact = trace(p, kit.velocity * dt, targets, groundAt, obstacle);
    if (impact.hit || impact.blocked) return impact;
    return p.age >= kit.life ? { expired: true } : null;
  }

  function damage(p, direct, target) {
    if (target.id === p.source || target.id === p.owner) return 0;
    const kit = weapons[p.kind], full = target.hull ? kit.hull : kit.foot;
    if (target === direct) return full;
    if (!kit.radius) return 0;
    return Math.round(full * Math.max(0, 1 - distance(p, target) / kit.radius));
  }

  return { rounds, weapons, choices, supplies, service, padAt, field, atField, performance, burn, lock, launch, guide, advance, damage,
    bays, hold, load, refitBlocked, thumperKg, canFitThumper };
});
