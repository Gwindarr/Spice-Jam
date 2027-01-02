// Shared between the server and solo play. All positions are in world units, time in seconds.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./tuning"), require("./world"), require("./thopter-hitboxes"));
  else root.ThopterKit = factory(root.GameTuning, root.GameWorld, root.ThopterHitboxes);
})(globalThis, function (Tuning, World, Hitboxes) {
  "use strict";
  // Clean, fueled airframes. The pilot and gun belts are included in kg.
  const dragonflyEngines = [[-.62, -.08, -1.42], [.62, -.08, -1.42]];
  const frames = {
    raptor: { label: "Raptor Scout", size: 1, hp: Tuning.raptorHealth, parts: Hitboxes.profiles.raptor,
      engines: [[-1.9, -.2, -3.8], [1.9, -.2, -3.8]], weakPoint: "exhaust", bays: 3, kg: 1750, fuelKg: 160,
      cruise: 58, boost: 108, agility: 0.9, strafe: 14, rounds: 192, weapon: "missile" },
    dragonfly: { label: "Dragonfly", size: 1, hp: 135, parts: Hitboxes.profiles.dragonfly,
      engines: dragonflyEngines, weakPoint: "engines", bays: 2, kg: 1250, fuelKg: 110,
      cruise: 52, boost: 94, agility: 1.08, strafe: 33, rounds: 192, weapon: "lasgun" },
    "dragonfly-solo": { label: "Dragonfly Solo", size: 0.8, hp: 108, parts: Hitboxes.profiles.solo,
      engines: dragonflyEngines, weakPoint: "engines", bays: 0, kg: 850, fuelKg: 55,
      cruise: 66, boost: 118, agility: 1.16, strafe: 38, rounds: 128, weapon: "scout" },
    lighter: { label: "Guild Lighter", size: 1, hp: 150, bays: 0, kg: 4200 },
  };
  // The field runs on time. Kinetic impacts flash it without consuming charge.
  const newShield = () => ({ active: false, charge: 1, delay: 0, hits: 0 });
  const shieldReady = s => s.delay <= 0 && s.charge >= 0.25;
  function toggleShield(s) {
    if (s.active) {
      s.active = false;
      s.delay = 0.6;
    } else if (shieldReady(s)) s.active = true;
    else return false;
    return true;
  }
  function drainShield(s, fraction) {
    s.charge = Math.max(0, s.charge - fraction);
    if (s.charge < 1e-8) Object.assign(s, { active: false, charge: 0, delay: 2.5 });
  }
  function stepShield(s, dt) {
    if (s.active) drainShield(s, dt / 12);
    else {
      s.charge = Math.min(1, s.charge + Math.max(0, dt - s.delay) / 16);
      s.delay = Math.max(0, s.delay - dt);
    }
  }
  function shieldHit(c, amount, cause) {
    // A blade or poison dart can hit the shell but cannot penetrate armor
    // or spend a vehicle's field. This also covers attacks aimed at a pilot.
    if (!(amount > 0) || cause === "knife" || cause === "maula") return { damage: 0 };
    const s = c.shield;
    if (s?.active && cause === "lasgun") {
      s.hits++;
      return { detonate: true };
    }
    const round = projectiles[cause];
    if (!round?.hull && cause !== "raptorGuns" && cause !== "patrol") return { damage: amount };
    if (!s?.active) {
      if (c.patrol && s && shieldReady(s)) c.raiseShield = true;
      return { damage: amount };
    }
    s.hits++;
    return { damage: 0 };
  }
  const odds = Tuning.holtzmanOdds;
  const total = odds.none + odds.shield + odds.gunner + odds.both;
  const backfirePercent = Math.round(100 * (odds.gunner + odds.both) / total);
  // Snapshot both ends before either pilot or craft can be destroyed.
  // This is the only roll, made by the server or by the offline game.
  function reaction(gunner, shield, random = Math.random) {
    const roll = random() * total;
    const outcome = roll < odds.none ? "none" : roll < odds.none + odds.shield ? "shield"
      : roll < odds.none + odds.shield + odds.gunner ? "gunner" : "both";
    const points = [];
    function add({ x, y, z }) {
      points.push({ x, y, z, scale: 0.25 + 1.75 * random() ** 2 });
    }
    if (outcome === "shield" || outcome === "both") add(shield);
    if (outcome === "gunner" || outcome === "both") add(gunner);
    return { outcome, points };
  }

  function reactionDamage(pos, points) {
    // Overlapping shock fronts count once, at the stronger of the two.
    let damage = 0;
    for (const p of points) {
      const d = Math.hypot(pos.x - p.x, pos.y - p.y, pos.z - p.z);
      damage = Math.max(damage, blastDamage(d / p.scale));
    }
    return damage;
  }
  // What a craft blowing up does at this distance: { foot, hull }.
  function wreckBlast(distance) {
    const inner = Tuning.wreckBlastInner, outer = Tuning.wreckBlastRadius;
    const share = Math.max(0, Math.min(1, (outer - distance) / (outer - inner)));
    return { foot: Math.round(Tuning.wreckBlastFoot * share), hull: Math.round(Tuning.wreckBlastHull * share) };
  }
  const WRECK_QUIET = ['atomic_holtzman', 'worm']; // these ends have their own effects
  const wreckBlasts = cause => !WRECK_QUIET.includes(cause);
  function blastDamage(distance) {
    const inner = Tuning.holtzmanExplosionLethalRadius, outer = Tuning.holtzmanExplosionDamageRadius;
    return distance < inner ? 999 : Tuning.holtzmanExplosionDamage * Math.max(0, (outer - distance) / (outer - inner));
  }

  const weapons = {
    missile: { name: "Missiles", rocket: true, turn: 2.1, capacity: 6, mountKg: 52, roundKg: 32, drag: 0.25, interval: 1.25, hull: 84, foot: 80, radius: 21, life: 3.2, velocity: 188 },
    lasgun: { name: "Lasgun", capacity: 54, mountKg: 122, roundKg: 0.23, drag: 0.12, interval: 0.14, range: 510, hull: 14, foot: 18, radius: 0, life: 0 },
    mine: { name: "Mines", capacity: 5, mountKg: 27, roundKg: 14, drag: 0.08, interval: 1.5, hull: 120, foot: 95, radius: 27, life: 40, armTime: 0.9 },
    scout: { name: "Guns only", capacity: 0, mountKg: 0, roundKg: 0, drag: 0 },
    cargo: { name: "Cargo", capacity: 0, mountKg: 38, roundKg: 0, drag: 0.12 },
    transport: { name: "Transport", capacity: 0, mountKg: 45, roundKg: 0, drag: 0.08 },
    cannon: { name: "Cannon", capacity: 20, mountKg: 86, roundKg: 3.5, drag: 0.14, interval: 0.62,
      hull: 62, foot: 75, radius: 0, life: 1.9, velocity: 330, gravity: 12 },
  };
  const choices = Object.keys(weapons);
  // Hand weapons never appear in the aircraft outfitter. Keep the ratings
  // together here so the server and solo play resolve the same projectile.
  const rifle = { interval: 0.24, hull: 8, foot: 45, radius: 0, life: 1.5, velocity: 380, gravity: 12 };
  const lance = { kind: "lance", name: "Fremen Lance", rocket: true, capacity: 4, interval: 1.35,
    hull: 72, foot: 76, radius: 10, life: 2.25, velocity: 270 };
  const hammer = { kind: "hammer", name: "Harkonnen Hammer", rocket: true, capacity: 3, interval: 2.2,
    hull: 100, foot: 92, radius: 18, life: 3.6, velocity: 152, turn: 1.35 };
  const launcher = team => team === "harkonnen" ? hammer : lance;
  const projectiles = { ...weapons, rifle, lance, hammer };

  // The client aims from the same point the server uses to create the shot.
  function footOrigin(position, crouching) {
    return { x: position.x, y: position.y + (crouching ? 2 : 3.3), z: position.z };
  }

  function footShot(owner, origin, d, id, kind, targets, visible) {
    const { x, y, z } = origin;
    const p = { id, kind, source: owner, owner, age: 0, x, y, z, d: { x: d.x, y: d.y, z: d.z } };
    if (projectiles[kind].turn) {
      const target = lock(p, d, targets, owner, undefined, visible);
      if (target) {
        p.lock = target.id;
        // Keep a deliberately sighted weak point as the Hammer tracks. Compute
        // it here from the accepted ray, never from a client-supplied part.
        const part = target.hull.frame?.parts && Hitboxes.contact(p, d, 510, target);
        if (part?.weak) {
          const dx = p.x + d.x * part.distance - target.x, dz = p.z + d.z * part.distance - target.z;
          const sin = Math.sin(target.yaw), cos = Math.cos(target.yaw);
          p.offset = { x: dx * cos - dz * sin, y: p.y + d.y * part.distance - target.y, z: dx * sin + dz * cos };
        }
      }
    }
    return p;
  }
  // Each bay fits one passenger seat or one full spice bag. The pilot sits up front.
  const bays = (model, thumper = false) => frames[model].bays - (model === "raptor" && thumper ? 1 : 0);
  const hold = (model, thumper) => bays(model, thumper) * Tuning.spiceMaxCarry;
  const capacity = (model, weapon) => Math.floor(weapons[weapon].capacity / (model === "dragonfly-solo" ? 2 : 1));
  const needsBay = weapon => weapon === "transport" || weapon === "cargo";
  const thumperKg = 65;
  function canFitThumper(craft) {
    return craft.thumperRack && craft.cargo <= hold(craft.pad.model, true) && craft.passengers.length <= bays(craft.pad.model, true);
  }
  function refitBlocked(craft, weapon) {
    if (needsBay(weapon) && !bays(craft.pad.model)) return "The Solo has no cabin · Use a Dragonfly or Raptor";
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
  // Fixed wing area: induced hover power scales with mass^1.5, drag power with speed^3.
  function performance(craft) {
    const frame = frames[craft.pad.model];
    const ref = frame.kg;
    const w = weapons[craft.weapon];
    const load = w.mountKg + w.roundKg * craft.payload + (craft.thumper ? thumperKg : 0)
      + (craft.cargo + (craft.bags || 0)) * 10 + craft.passengers.length * 95;
    const kg = ref + load - (100 - craft.fuel) * frame.fuelKg / 100 - (frame.rounds - craft.ammo) * 0.14;
    const lift = (kg / ref) ** 1.5;
    const drag = 1 + w.drag + (craft.thumper ? 0.04 : 0);
    // At clean top speed 34% of the available power supports the aircraft.
    const speed = Math.cbrt(Math.max(0.1, 1 - 0.34 * lift) / (0.66 * drag));
    const share = craft.mode === "hover" ? 1 : craft.mode === "jet" ? 0.34 : 0.55;
    // On fire: slower, and sluggish to turn, accelerate and climb.
    const fire = onFire(craft);
    const pace = fire ? Tuning.raptorFireSpeed : 1;
    return { kg, load, strafe: frame.strafe * (ref / kg) * pace, response: frame.agility * ref / kg * (fire ? Tuning.raptorFireResponse : 1),
      burn: share * lift + (1 - share) * drag, cruise: speed * frame.cruise * pace, boost: speed * frame.boost * pace };
  }
  // Use the flight simulation itself for each outfitter comparison.
  function previewLoadout(craft, weapon, thumper = craft.thumper) {
    const model = craft.pad.model;
    const payload = capacity(model, weapon);
    const cargo = weapon === "cargo" ? hold(model, thumper) : 0;
    const riders = weapon === "transport" ? bays(model, thumper) : 0;
    const full = { ...craft, mode: "glide", weapon, cargo, thumper, bags: 0, passengers: Array(riders),
      payload, ammo: frames[model].rounds, fuel: 100 };
    return { ...performance(full), payload, cargo, riders };
  }
  // The same hull level at which flames show.
  function onFire(craft) {
    const hp = craft.frame?.hp ?? frames[craft.pad?.model]?.hp;
    return !craft.down && craft.health > 0 && craft.health < Tuning.raptorFireBelow * hp;
  }
  // Hull a burning craft loses in dt seconds. Shields do not stop it.
  function fireDamage(craft, dt) {
    return onFire(craft) ? Tuning.raptorFireDamage * craft.frame.hp * dt : 0;
  }
  function supplies(model) {
    const { weapon, rounds } = frames[model];
    if (!weapon) return {};
    return { weapon, ammo: rounds, payload: capacity(model, weapon), fuel: 100, cargo: 0, bags: 0, plumeCargo: 0, passengers: [], thumper: false };
  }
  function service(craft, weapon = craft.weapon) {
    if (!craft.armed || !choices.includes(weapon) || refitBlocked(craft, weapon)) return false;
    const { rounds } = frames[craft.pad.model];
    const payload = capacity(craft.pad.model, weapon);
    if (craft.weapon === weapon && craft.ammo === rounds && craft.fuel === 100 && craft.payload === payload) return false;
    Object.assign(craft, { weapon, ammo: rounds, payload, fuel: 100, heat: 0, jammed: false });
    return true;
  }
  function padAt(position, pads, team) {
    return pads.find(p => p.model !== "lighter" && p.id !== "arrakeen" && (!team || p.id.startsWith("caladan-") || p.id === team || p.id.startsWith(team + "-"))
      && Math.hypot(position.x - p.x, position.z - p.z) <= Tuning.raptorRearmRange);
  }
  function burn(craft, dt) {
    if (!craft.armed || craft.mode === "landed") return;
    const rate = craft.mode === "jet" ? 1.1 : craft.mode === "hover" ? 0.3 : 0.43;
    // The Solo burns less fuel in kg per second but has only half the Dragonfly's tank.
    const tankRate = craft.pad.model === "dragonfly-solo" ? 1.4 : 1;
    craft.fuel = Math.max(0, craft.fuel - rate * tankRate * performance(craft).burn * dt);
  }

  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  function lock(origin, d, targets, source, cone = 0.987, visible) {
    let best = null, score = cone;
    for (const t of targets) {
      // Never guide a player's rocket into the installation they are
      // protecting. Physical impacts and splash still use the full list.
      if (!t.hull || t.hull.friendlyObjective || t.id === source) continue;
      const r = distance(t, origin);
      if (r < 1 || r > 510) continue;
      const dot = ((t.x - origin.x) * d.x + (t.y - origin.y) * d.y + (t.z - origin.z) * d.z) / r;
      // A hidden hull must not displace a visible target inside the cone.
      if (dot > score && (!visible || visible(origin, t))) { best = t; score = dot; }
    }
    return best;
  }

  function launch(craft, direction, targets, id, visible) {
    const size = frames[craft.pad.model].size;
    const offset = (craft.weapon === "mine" ? -13 : Tuning.raptorGunForward) * size;
    const p = {
      id, kind: craft.weapon, source: craft.id, owner: craft.occupant, age: 0,
      x: craft.x + Math.sin(craft.yaw) * offset, y: craft.y + Tuning.raptorGunHeight * size,
      z: craft.z + Math.cos(craft.yaw) * offset, d: { x: direction.x, y: direction.y, z: direction.z },
    };
    if (p.kind === "missile") p.lock = lock(p, p.d, targets, p.source, undefined, visible)?.id;
    return p;
  }

  // Only handheld shots use component hitboxes. Mounted ordnance and
  // non-aircraft targets retain their original collision volumes.
  function trace(p, length, targets, groundAt, obstacle) {
    const { d } = p;
    let reach = length, blocked = false, hit = null, part = null;
    const shoulder = p.kind === "lance" || p.kind === "hammer";
    const handheld = shoulder || p.kind === "rifle";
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
      if (t.machine) {
        const entry = t.intersect(p, d, reach);
        if (entry != null) { reach = entry; hit = t; part = null; }
        continue;
      }
      if (handheld && t.hull?.frame?.parts) {
        const entry = Hitboxes.contact(p, d, reach, t);
        if (entry) { reach = entry.distance; hit = t; part = entry; }
        continue;
      }
      const size = t.hull?.frame?.size ?? 1;
      const radius = t.hull ? 5.2 * size : 2.2;
      for (const along of t.hull ? [-6 * size, 0, 6 * size] : [0]) {
        const x = t.x + (along && Math.sin(t.yaw) * along) - p.x;
        const y = t.y - p.y;
        const z = t.z + (along && Math.cos(t.yaw) * along) - p.z;
        const dot = x * d.x + y * d.y + z * d.z;
        const disc = radius * radius - (x * x + y * y + z * z - dot * dot);
        if (disc < 0 || dot < -radius) continue;
        const s = Math.max(0, dot - Math.sqrt(disc));
        if (s <= reach && dot + Math.sqrt(disc) >= 0) { reach = s; hit = t; part = null; }
      }
    }
    p.x += d.x * reach;
    p.y += d.y * reach;
    p.z += d.z * reach;
    if (!hit || !handheld) return { hit, blocked };
    const shielded = Boolean(hit.hull?.shield?.active || hit.dummy?.shieldActive || hit.player?.shieldActive);
    const critical = Boolean(shoulder && part?.weak && !shielded);
    const contact = { zone: part?.name, shielded, critical };
    if (hit.machine) {
      contact.zone = "Sandcomb";
      contact.loss = Math.min(hit.machine.health, damage(p, hit, hit));
      contact.destroyed = contact.loss >= hit.machine.health;
    }
    if (part) {
      contact.loss = shielded ? 0 : Math.min(hit.hull.health, damage(p, hit, hit, contact));
      contact.destroyed = contact.loss >= hit.hull.health;
    }
    return { hit, blocked, contact };
  }

  // A missile can lose a target in a sharp break. Mines hang where they were released.
  function guide(p, dt, targets) {
    let t = p.lock && targets.find(o => o.id === p.lock);
    if (!t) return;
    if (p.offset) {
      const sin = Math.sin(t.yaw), cos = Math.cos(t.yaw), q = p.offset;
      t = { x: t.x + q.x * cos + q.z * sin, y: t.y + q.y, z: t.z - q.x * sin + q.z * cos };
    }
    const r = Math.max(0.001, distance(t, p)), d = p.d;
    const x = (t.x - p.x) / r, y = (t.y - p.y) / r, z = (t.z - p.z) / r;
    const dot = d.x * x + d.y * y + d.z * z;
    if (dot < 0.35) { p.lock = null; return; }
    const k = Math.min(1, projectiles[p.kind].turn * dt / Math.max(0.001, Math.acos(Math.min(1, dot))));
    d.x += (x - d.x) * k;
    d.y += (y - d.y) * k;
    d.z += (z - d.z) * k;
    const norm = Math.hypot(d.x, d.y, d.z);
    d.x /= norm; d.y /= norm; d.z /= norm;
  }

  // Returns null while in flight, otherwise an impact or a silent expiry.
  function advance(p, dt, targets, groundAt, obstacle) {
    const kit = projectiles[p.kind];
    dt = Math.min(dt, Math.max(0, kit.life - p.age));
    p.age += dt;
    if (p.kind === "mine") {
      if (p.age >= kit.life) return { expired: true };
      if (p.age < kit.armTime) return null;
      const hit = targets.find(t => t.id !== p.source && t.id !== p.owner && distance(p, t) < (t.hull ? 16 : 10));
      return hit ? { hit } : null;
    }
    if (p.kind === "lasgun") return trace(p, kit.range, targets, groundAt, obstacle);
    if (kit.turn) guide(p, dt, targets);
    // Trace the chord using the midpoint velocity. Keep the initial direction
    // so gravity gives the same displacement at any simulation tick rate.
    const initial = p.d;
    let length = kit.velocity * dt;
    if (kit.gravity) {
      const { x, y, z } = initial;
      const vertical = y - kit.gravity * (p.age - dt / 2) / kit.velocity;
      const speed = Math.hypot(x, vertical, z);
      p.d = { x: x / speed, y: vertical / speed, z: z / speed };
      length *= speed;
    }
    if (!groundAt) { // Online clients only extrapolate until the server reports impact.
      p.x += p.d.x * length;
      p.y += p.d.y * length;
      p.z += p.d.z * length;
      p.d = initial;
      return null;
    }
    const impact = trace(p, length, targets, groundAt, obstacle);
    p.d = initial;
    if (impact.hit || impact.blocked) return impact;
    return p.age >= kit.life ? { expired: true } : null;
  }

  // A direct hit transfers mostly forward momentum. Splash radiates away
  // from the blast. Use the hit before the shield absorbs any damage.
  function missileImpulse(p, direct, target, amount) {
    const c = target.hull;
    const kg = c.armed && !c.patrol ? performance(c).kg : c.frame.kg;
    const r = Math.max(.01, distance(target, p));
    const forward = target === direct ? .72 : 0;
    const radial = (1 - forward) / r;
    const x = p.d.x * forward + (target.x - p.x) * radial;
    const y = p.d.y * forward + (target.y - p.y) * radial;
    const z = p.d.z * forward + (target.z - p.z) * radial;
    // A level impact also kicks the aircraft up out of its flight path.
    const lift = y + .27 * Math.hypot(x, z);
    const transmitted = c.shield?.active ? Tuning.shieldImpulseFraction : 1;
    const scale = transmitted * (Tuning.missileImpulse / kg) * (amount / weapons.missile.hull)
      / Math.max(.01, Math.hypot(x, lift, z));
    return { x: x * scale, y: lift * scale, z: z * scale };
  }

  function addKick(c, impulse) {
    const landed = c.mode === "landed";
    const x = impulse.x + (c.kick?.vx || 0);
    const y = impulse.y + (c.kick?.vy || 0);
    const z = impulse.z + (c.kick?.vz || 0);
    const k = Math.min(1, 80 / Math.max(1, Math.hypot(x, y, z)));
    const sin = Math.sin(c.yaw), cos = Math.cos(c.yaw);
    const tilt = landed ? .007 : .031;
    c.kick = {
      vx: landed ? 0 : x * k, vy: landed ? 0 : y * k, vz: landed ? 0 : z * k,
      roll: -(x * cos - z * sin) * k * tilt,
      tip: -(x * sin + z * cos + y * .4) * k * tilt * .72,
      age: 0, bank: 0, pitch: 0,
    };
  }

  // Integrate the extra world-space velocity separately from steering. The
  // stabilizers oppose it exponentially and rock past level on recovery.
  function stepKick(c, dt) {
    const q = c.kick;
    if (!q) return;
    const time = Math.min(dt, 2 - q.age);
    const decay = Math.exp(-Tuning.missileRecovery * time);
    const travel = (1 - decay) / Tuning.missileRecovery;
    q.dx = q.vx * travel;
    q.dy = q.vy * travel;
    q.dz = q.vz * travel;
    q.vx *= decay;
    q.vy *= decay;
    q.vz *= decay;
    q.age += time;
    const rock = Math.exp(-3 * q.age) * Math.cos(7 * q.age);
    q.bank = q.roll * rock;
    q.pitch = q.tip * rock;
    if (q.age >= 2) c.kick = null;
    return q;
  }

  // Whoever fired it is never struck by the round itself, but stands in its blast like anyone else.
  // Where a hit pushes from: the middle of a blast, or back along the path of a direct hit.
  function cameFrom(p, direct) {
    const back = direct && p.d ? 4 : 0;
    return { x: p.x - back * (p.d?.x ?? 0), y: p.y - back * (p.d?.y ?? 0), z: p.z - back * (p.d?.z ?? 0) };
  }

  function damage(p, direct, target, contact) {
    const kit = projectiles[p.kind], full = target.hull || target.machine ? kit.hull : kit.foot;
    if ((target.id === p.source || target.id === p.owner) && (target === direct || !kit.radius)) return 0;
    if (target === direct) return contact?.critical ? target.hull.frame.hp : full;
    if (!kit.radius) return 0;
    return Math.round(full * Math.max(0, 1 - distance(p, target) / kit.radius));
  }

  return { newShield, shieldReady, toggleShield, stepShield, shieldHit, reaction, backfirePercent, reactionDamage, blastDamage, wreckBlast, wreckBlasts,
    frames, capacity, needsBay, weapons, choices, rifle, launcher, footOrigin, footShot, projectiles, supplies, service, padAt, field, atField, performance, previewLoadout, burn, lock, launch, trace, guide, advance, damage, cameFrom,
    missileImpulse, addKick, stepKick, onFire, fireDamage,
    bays, hold, load, refitBlocked, thumperKg, canFitThumper };
});
