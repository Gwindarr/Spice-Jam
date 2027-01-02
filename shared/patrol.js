// The same simulation runs on the server and in offline play. All coordinates are
// at skid height, in metres. Patrol aircraft never take a player's parking spot.
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./world"), require("./tuning"), require("./thopter-kit"));
  } else root.HarkonnenPatrol = factory(root.GameWorld, root.GameTuning, root.ThopterKit);
})(globalThis, function (World, Tuning, Kit) {
  "use strict";
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const frame = Kit.frames["dragonfly-solo"];
  const limit = World.CONFIG.worldSize / 2 - 40;
  const callDelay = 4, warning = 6, duration = 75, cooldown = 150;
  const bases = Object.values(World.CONFIG.bases);
  const contactRange = 1250;

  function ships() {
    return [0, 1].map(i => ({
      id: "patrol-" + i, patrol: true, frame, armed: true, team: "harkonnen",
      occupant: "patrol-" + i, mode: "glide", down: true, health: frame.hp,
    }));
  }

  function exposed(c) {
    return c.armed && !c.down && c.occupant && c.mode !== "landed" && Number.isFinite(c.y)
      && !World.onCaladan(c.x, c.z) && distance(c, Kit.field) > 180 && bases.every(b => distance(c, b) > 170);
  }

  function create({ wing = ships(), ground, obstacle, shoot, damage, observers, desert }) {
    let phase = "idle", age = 0, wait = 0, serial = 0, lost = 0, anchor, target;
    let scheduled, approach, objective, outOfSight;
    let nextBurst = 0, turn = 0, exposure = 0, exitYaw = 0;
    const rounds = [];

    function clear(delay = 0) {
      desert?.reset();
      scheduled = null;
      objective = null;
      target = null;
      phase = "idle";
      exposure = age = 0;
      wait = delay;
      rounds.length = 0;
      for (const c of wing) c.down = true;
    }

    // Give the caller time to close the panel and resume before the approach.
    function schedule(route) {
      clear();
      scheduled = desert.routeOver(route);
      phase = "scheduled";
    }

    function start(p, defendedSite = null) {
      if (phase !== "idle" || World.onCaladan(p.x, p.z)) return false;
      objective = defendedSite;
      serial++;
      phase = "inbound";
      lost = age = turn = 0;
      nextBurst = warning;
      target = null;
      // Enter ahead of the pilot. Near a map edge, approach from inland.
      const yaw = Math.max(Math.abs(p.x), Math.abs(p.z)) > limit - 680 ? Math.atan2(-p.x, -p.z) : p.yaw;
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      approach = { x: p.x, z: p.z };
      anchor = { x: p.x + 175 * sin, z: p.z + 175 * cos };
      wing.forEach((c, i) => {
        const side = i ? 1 : -1;
        const x = p.x + (540 + 65 * i) * sin + side * 48 * cos;
        const z = p.z + (540 + 65 * i) * cos - side * 48 * sin;
        Object.assign(c, { x, z, y: Math.max(p.y + 18, ground(x, z) + 62) + i * 14,
          yaw: wrap(yaw + Math.PI), bank: 0, pitch: 0, speed: 60, mode: "glide", side,
          entryYaw: desert?.active ? wrap(yaw + Math.PI) : wrap(yaw + Math.PI - side * (i ? 0.65 : 0.37)), entryHeight: p.y + (i ? 65 : 10),
          shield: { ...Kit.newShield(), active: true }, lastHits: 0, kick: null, raiseShield: false, lowerAt: warning + (i ? 3.5 : 1),
          evadeUntil: 0, readyAt: 0, lastHealth: frame.hp,
          down: false, downCause: undefined, health: frame.hp, ammo: frame.rounds, burst: 0, breakUntil: 0 });
      });
      return true;
    }

    function steer(c, prey, dt) {
      const range = prey ? distance(c, prey) : Infinity;
      // Break across the beam after a hit. Commit to the turn, then leave
      // a window to finish the pass even under sustained machine gun fire.
      if ((c.health < c.lastHealth || c.shield.hits > c.lastHits) && age >= c.readyAt) {
        c.evadeYaw = wrap(c.yaw - c.side * 1.3);
        c.evadeHeight = c.y + (c.side > 0 && c.y - ground(c.x, c.z) > 84 ? -32 : 36);
        c.evadeUntil = age + 1.25;
        c.readyAt = age + 3.2;
        c.burst = 0;
      }
      c.lastHealth = c.health;
      c.lastHits = c.shield.hits;
      const pass = prey && range < 65 && age >= c.breakUntil;
      if (pass) c.breakUntil = age + 3.2;
      const breaking = age < c.breakUntil;
      let desired, speed, height;
      if (phase === "leaving") {
        desired = exitYaw + c.side * 0.08;
        speed = 100;
        height = objective ? c.y + 12 : ground(c.x, c.z) + 135;
      } else if (age < c.evadeUntil) {
        desired = c.evadeYaw;
        speed = 90;
        height = c.evadeHeight;
      } else if (desert?.active && !prey && !desert.searching) {
        desired = c.entryYaw;
        speed = 58;
        height = ground(c.x, c.z) + 65 + c.side * 8;
      } else if (phase === "inbound") {
        desired = age < 4 ? c.entryYaw : Math.atan2(approach.x - c.x, approach.z - c.z);
        speed = 56;
        height = c.entryHeight;
      } else if (prey && !breaking) {
        // Offset pursuit leaves a lane between the two attackers on each pass.
        desired = Math.atan2(prey.x - c.x, prey.z - c.z) + c.side * Math.min(0.24, 23 / Math.max(1, range));
        speed = range > 320 ? 86 : range > 160 ? 60 : 45;
        height = prey.y + (c.side > 0 ? 22 : 6);
      } else {
        const a = age * 0.32 + c.side * 1.5;
        desired = breaking ? c.yaw + c.side * 0.22 :
          Math.atan2(anchor.x + Math.sin(a) * 155 - c.x, anchor.z + Math.cos(a) * 155 - c.z);
        speed = 58;
        height = ground(c.x, c.z) + 76 + c.side * 12;
      }
      if (Math.max(Math.abs(c.x), Math.abs(c.z)) > limit - 140) desired = Math.atan2(-c.x, -c.z);
      const rate = clamp(wrap(desired - c.yaw) * 2.2, -1.35, 1.35);
      c.yaw = wrap(c.yaw + rate * dt);
      c.bank += (rate * 0.52 - c.bank) * (1 - Math.exp(-4 * dt));
      c.speed += clamp(speed - c.speed, -24 * dt, 20 * dt);
      c.mode = c.speed > 74 ? "jet" : "glide";
      const dx = Math.sin(c.yaw), dz = Math.cos(c.yaw);
      const kick = Kit.stepKick(c, dt);
      c.x = clamp(c.x + c.speed * dx * dt + (kick?.dx ?? 0), -limit, limit);
      c.z = clamp(c.z + c.speed * dz * dt + (kick?.dz ?? 0), -limit, limit);
      const floor = ground(c.x, c.z) + 34;
      const ahead = ground(c.x + dx * 85, c.z + dz * 85) + 48;
      const climb = clamp(Math.max(height, floor, ahead) - c.y, -22, 26);
      c.y = Math.max(floor, c.y + climb * dt + (kick?.dy ?? 0));
      c.pitch += (Math.atan2(climb, c.speed) - c.pitch) * (1 - Math.exp(-3 * dt));
    }

    // Infantry supply a body center. Aircraft and installations supply skid height.
    function aimHeight(prey) {
      return prey.infantry ? prey.y : prey.y + Tuning.raptorHullHeight * prey.frame.size / 2;
    }

    function attack(c, prey, index) {
      const dx = prey.x - c.x, dz = prey.z - c.z;
      const dy = aimHeight(prey) - c.y - Tuning.raptorGunHeight * frame.size;
      const range = Math.hypot(dx, dy, dz);
      if (!c.ammo || range > 325 || range < 52 || age < c.evadeUntil || age < c.breakUntil ||
          Math.abs(wrap(Math.atan2(dx, dz) - c.yaw)) > Tuning.raptorGunYaw ||
          dy / range > 0.54 || dy / range < -0.83) {
        c.burst = 0;
        return;
      }
      if (!c.burst) {
        if (nextBurst > age || (index !== turn && !wing[turn].down && age < nextBurst + 1)) return;
        c.burst = 3;
        c.nextShot = age;
        nextBurst = age + 3.5;
        turn = 1 - index;
      }
      if (age < c.nextShot) return;
      c.nextShot += 0.16;
      c.burst--;
      c.ammo--;
      // Aim at the current position. Rounds take time to cross the gap, so a
      // pilot who breaks across the line of fire can dodge the whole burst.
      const d = { x: dx / range, y: dy / range, z: dz / range };
      rounds.push({ x: c.x + d.x * 8, y: c.y + Tuning.raptorGunHeight * frame.size + d.y * 8,
        z: c.z + d.z * 8, d, left: Tuning.raptorGunRange, target: prey, shooter: c });
      shoot({ id: c.id, direction: d });
    }

    function validTarget(p, pilots, defender) {
      if (p.infantry) return desert?.active ? desert.update(p) : p === defender;
      return p === objective ? !p.down : pilots.includes(p) && exposed(p);
    }

    function withdraw() {
      if (phase !== "sweep" && phase !== "inbound") return;
      // Raiding scouts head back along their approach, regular patrols fly home.
      const home = World.CONFIG.bases.harkonnen;
      exitYaw = objective ? Math.atan2(anchor.x - approach.x, anchor.z - approach.z)
        : Math.atan2(home.x - anchor.x, home.z - anchor.z);
      phase = "leaving";
      outOfSight = 0;
      target = null;
      age = 0;
    }

    // Withdrawing ends their attack. A normal patrol can still be followed
    // and shot down. Give distant players' last rounds time to reach it too.
    function gone(dt, pilots) {
      if (objective) return age >= 9;
      const viewers = observers ? observers() : pilots;
      for (const p of viewers) {
        if (p.health <= 0 || p.down || !Number.isFinite(p.y)) continue;
        if (wing.some(c => !c.down && Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z) <= contactRange)) {
          outOfSight = 0;
          return false;
        }
      }
      const hit = wing.some(c => !c.down && (c.health < c.lastHealth || c.shield.hits > c.lastHits));
      outOfSight = hit ? 0 : outOfSight + dt;
      return age >= 9 && outOfSight >= 4;
    }

    const inSector = p => distance(p, anchor) <= 1100;

    function step(dt, pilots, autoStart = true, defender = null) {
      if (phase === "scheduled") {
        age += dt;
        if (age >= callDelay) {
          phase = "idle";
          start(scheduled);
          scheduled = null;
        }
        return;
      }
      if (phase === "idle") {
        if (!autoStart) return;
        wait = Math.max(0, wait - dt);
        if (wait) return;
        const p = pilots.find(exposed);
        exposure = p ? exposure + dt : 0;
        if (exposure >= 25) start(p);
        else if (desert && !p) {
          const route = desert.approach(dt);
          if (route) start(route);
        }
        return;
      }
      age += dt;
      if (phase === "cleared") {
        if (age >= 5) clear(cooldown);
        return;
      }
      if (wing.every(c => c.down)) {
        phase = "cleared";
        age = 0;
        target = null;
        rounds.length = 0;
        return;
      }
      if (phase === "inbound" && (age >= warning || desert?.provoked)) {
        phase = "sweep";
        if (desert?.provoked) nextBurst = age;
      }
      const leader = wing.find(c => !c.down);
      let nearest = 720;
      target = null;
      if (phase === "sweep") {
        for (const p of pilots) {
          if (!exposed(p) || !inSector(p)) continue;
          const d = distance(p, leader);
          if (d < nearest) { target = p; nearest = d; }
        }
        if (desert?.active) {
          const foot = desert.scan(wing, dt);
          if (foot && (!target || desert.provoked || distance(foot, leader) < nearest)) {
            target = foot;
            anchor = { x: foot.x, z: foot.z };
          }
          if (!target && (desert.searching ? lost >= 8 : age >= 14)) withdraw();
        }
        if (objective && !objective.down && defender && !defender.concealed && inSector(defender) &&
            distance(defender, leader) < nearest) target = defender;
        // Keep attacking the installation on alternate passes.
        if (objective && !objective.down && (!target || Math.floor(age / 12) % 2 === 0)) target = objective;
        lost = target ? 0 : lost + dt;
        if (age >= duration || lost > 16) withdraw();
      }
      if (phase === "leaving") {
        if (gone(dt, pilots)) { clear(cooldown); return; }
        // Lead a pursuer back into the map instead of circling at its edge.
        if (!objective && Math.max(Math.abs(leader.x), Math.abs(leader.z)) > limit - 140)
          exitYaw = Math.atan2(-leader.x, -leader.z);
      }
      wing.forEach((c, i) => {
        if (c.down) return;
        if (c.raiseShield || (phase === "sweep" && !c.shield.active && c.shield.charge >= .6)) {
          if (!c.shield.active && Kit.toggleShield(c.shield)) c.lowerAt = age + 2.4;
          c.raiseShield = false;
        }
        if (c.shield.active && (age >= c.lowerAt || phase === "leaving")) Kit.toggleShield(c.shield);
        Kit.stepShield(c.shield, dt);
        steer(c, target, dt);
        if (target && (!desert?.active || !target.infantry || desert.canSee(c, target))) attack(c, target, i);
        else c.burst = 0;
      });
      for (let i = rounds.length - 1; i >= 0; i--) {
        const r = rounds[i], p = r.target;
        if (!validTarget(p, pilots, defender)) { rounds.splice(i, 1); continue; }
        const victim = p.infantry ? p : { hull: p, id: p.id, x: p.x, y: aimHeight(p), z: p.z, yaw: p.yaw };
        const length = Math.min(r.left, Tuning.raptorGunSpeed * dt);
        const result = Kit.trace(r, length, [victim], ground, obstacle);
        r.left -= length;
        if (result.hit) damage(p, p.infantry ? Tuning.raptorGunFootDamage : 8, r.shooter);
        if (result.hit || result.blocked || r.left <= 0) rounds.splice(i, 1);
      }
    }

    function snapshot() {
      if (phase === "idle") return null;
      if (scheduled) return { serial, phase, arrivesIn: Math.ceil(callDelay - age), ships: [] };
      return { serial, phase, target: target?.id, ships: wing.map(c => ({
        x: c.x, y: c.y, z: c.z, yaw: c.yaw, mode: c.mode,
        bank: c.bank + (c.kick?.bank ?? 0), pitch: c.pitch + (c.kick?.pitch ?? 0),
        shield: { ...c.shield }, health: c.health, down: c.down, downCause: c.downCause, speed: c.speed,
      })) };
    }
    return { wing, schedule, start, step, snapshot, clear, withdraw, dismiss: () => clear(cooldown), get phase() { return phase; },
      get objective() { return objective; }, get target() { return target?.id; } };
  }
  return { ships, create, duration, contactRange };
});
