// The server handles both thopters' nose guns and the Raptor's underslung thumper.
// The page asks to fire, reports hits and picks where to drop; everything is checked here against
// where the server has the craft. The page's half is client/vehicles/raptor-weapons.js and the numbers are
// in tuning.js.
const Harvester = require('../shared/harvester');
const World = require('../shared/world');
const Rules = require('./game-rules');
const Tuning = require('../shared/tuning');
const Kit = require('../shared/thopter-kit');
const City = require('./city-collision');

const LATENCY = 0.25;        // seconds of leeway on a dart's flight time
const SHOTS_KEPT = 24;       // darts that may still hit something
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

// Seconds to fall `drop` units when let go at vertical speed vy (up is positive).
const fallSeconds = (drop, vy) => (vy + Math.sqrt(vy * vy + 2 * Tuning.raptorThumperGravity * Math.max(0, drop))) / Tuning.raptorThumperGravity;

function createRaptorWeapons({ terrain, vehicles, surfaceAt, getHarvester = () => null, players = new Map(), broadcast, hurt, detonate }) {
  const flyingCraft = player => {
    const craft = player && player.health > 0 ? vehicles.craftOf(player) : null;
    return craft?.armed && craft.fuel > 0 && !craft.down && craft.mode !== 'landed' ? craft : null;
  };

  // Heat falls a moment after the last dart. Guns that overheat stay locked until they have cooled.
  function cool(craft, now) {
    const since = Math.max(craft.heatAt ?? 0, (craft.firedAt ?? 0) + Tuning.raptorGunCoolDelay * 1000);
    if (now > since) {
      craft.heat = Math.max(0, (craft.heat ?? 0) - ((now - since) / 1000) * Tuning.raptorGunCoolRate);
      craft.heatAt = now;
    }
    if (craft.jammed && craft.heat <= Tuning.raptorGunReadyHeat) craft.jammed = false;
  }

  function validAim(craft, d) {
    if (!Rules.record(d) || !['x', 'y', 'z'].every(k => Rules.finite(d[k]))) return false;
    if (Math.abs(Math.hypot(d.x, d.y, d.z) - 1) > 0.01) return false;
    // The guns turn a little in their mount, no further. The leeway covers a move still on its way.
    if (Math.abs(wrap(Math.atan2(d.x, d.z) - craft.yaw)) > Tuning.raptorGunYaw + 0.15) return false;
    const pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
    return pitch <= Tuning.raptorGunUp + 0.05 && pitch >= -Tuning.raptorGunDown - 0.05;
  }

  function fire(player, data, now = Date.now()) {
    const craft = flyingCraft(player);
    const d = data?.direction;
    if (!craft || !craft.ammo || !Number.isInteger(data?.shot) || !validAim(craft, d)) return null;
    cool(craft, now);
    // Darts bunch up on the way here, so the rate is judged over a few of them.
    const interval = 1000 / Tuning.raptorGunRate;
    const due = Math.max(craft.nextDartAt ?? 0, now - interval * 3);
    if (craft.jammed || now < due - interval) return null;
    craft.nextDartAt = due + interval;
    craft.ammo--;
    craft.heat = Math.min(1, (craft.heat ?? 0) + Tuning.raptorGunHeat);
    if (craft.heat >= 1) craft.jammed = true;
    craft.firedAt = craft.heatAt = now;
    player.gunsAt = now;
    const forward = Tuning.raptorGunForward * craft.frame.size;
    const shot = {
      id: data.shot, at: now, direction: { x: d.x, y: d.y, z: d.z },
      x: craft.x + Math.sin(craft.yaw) * forward, y: craft.y + Tuning.raptorGunHeight * craft.frame.size,
      z: craft.z + Math.cos(craft.yaw) * forward,
    };
    craft.shots = [...(craft.shots || []), shot].slice(-SHOTS_KEPT);
    return shot;
  }

  // Rules.visible adds standing chest height. Muzzles and hull centres are
  // already world positions, so check the actual line between them.
  function visibleFromWeapon(a, b) {
    return Rules.visible(terrain, { x:a.x, y:a.y - 3.3, z:a.z }, { x:b.x, y:b.y - 3.3, z:b.z });
  }

  // Whether a dart the player fired could have reached any of these points by now. Uses the dart up.
  function reaches(player, shotId, points, tolerance, now) {
    const craft = player && vehicles.craftOf(player);
    const shot = craft?.shots?.find(s => s.id === shotId);
    if (!shot) return false;
    const d = shot.direction, age = (now - shot.at) / 1000;
    for (const p of points) {
      const dx = p.x - shot.x, dy = p.y - shot.y, dz = p.z - shot.z;
      const along = dx * d.x + dy * d.y + dz * d.z;
      if (along < -tolerance || along > Tuning.raptorGunRange + tolerance) continue;
      if (Math.hypot(dx - along * d.x, dy - along * d.y, dz - along * d.z) > tolerance) continue;
      if (age + LATENCY < along / Tuning.raptorGunSpeed || age > Tuning.raptorGunRange / Tuning.raptorGunSpeed + 1) continue;
      if (!visibleFromWeapon(shot, p)) continue;
      craft.shots = craft.shots.filter(s => s !== shot);
      return true;
    }
    return false;
  }

  function hitPlayer(player, target, shotId, now = Date.now()) {
    if (!target || target === player || target.health <= 0 || target.vehicle) return 0;
    return reaches(player, shotId, [{ x: target.x, y: target.y + 2.6, z: target.z }], 5, now) ? Tuning.raptorGunFootDamage : 0;
  }

  function hitCraft(player, target, shotId, now = Date.now()) {
    if (!target || target.down || target === vehicles.craftOf(player)) return 0;
    const size = target.frame.size;
    const y = (target.y ?? World.groundHeight(terrain, target.x, target.z)) + Tuning.raptorHullHeight * size / 2;
    const points = [-10, -5, 0, 5, 10].map(a => ({ x: target.x + Math.sin(target.yaw) * a * size, y, z: target.z + Math.cos(target.yaw) * a * size }));
    return reaches(player, shotId, points, 10 * size, now) ? Tuning.raptorGunHullDamage : 0;
  }

  // Where a dart meets the ground, or null when it runs out of range first.
  function groundHit(shot) {
    const d = shot.direction;
    for (let s = 0; s <= Tuning.raptorGunRange; s += 4) {
      const x = shot.x + d.x * s, z = shot.z + d.z * s;
      if (shot.y + d.y * s <= World.groundHeight(terrain, x, z)) return { x, z, sand: surfaceAt(x, z) === 'sand' };
    }
    return null;
  }

  // Darts hammering sand are a noise the worm can follow. Sustained fire at one place builds up in
  // a single hotspot, so it cannot crowd the other noises out of the list.
  function noise(player, shot, hotspots, push) {
    const at = groundHit(shot);
    if (!at?.sand) return;
    const old = hotspots.find(h => h.kind === 'gunfire' && h.ownerId === player.id);
    const near = old && Math.hypot(old.x - at.x, old.z - at.z) < Tuning.raptorGunNoiseSpread;
    const strength = Math.min(1, (near ? old.baseStrength : 0) + Tuning.raptorGunNoise);
    if (old) hotspots.splice(hotspots.indexOf(old), 1);
    const spot = push('gunfire', at.x, at.z, strength, { radius: Tuning.raptorGunNoiseRadius, ttl: Tuning.raptorGunNoiseSeconds, signLevel: strength });
    if (spot) spot.ownerId = player.id;
  }

  // Lets the thumper go. mark is where the pilot's sight says it will land; the wind and the fall
  // carry it off by more the higher it is dropped. Returns the fall, or why not.
  function drop(player, mark, now = Date.now(), random = Math.random) {
    const craft = flyingCraft(player);
    if (!craft) return { refused: 'landed' };
    if (!craft.thumper) return { refused: 'empty' };
    if (now < (player.thumperUntil || 0)) return { refused: 'busy' };
    const edge = World.CONFIG.worldSize / 2 - 14;
    const inside = v => Math.max(-edge, Math.min(edge, v));
    const height = Math.max(0, craft.y - World.groundHeight(terrain, craft.x, craft.z));
    const vy = Rules.finite(mark?.vy) ? Math.max(-60, Math.min(60, mark.vy)) : 0; // a dive throws it down
    let x = craft.x, z = craft.z;
    if (Rules.finite(mark?.x) && Rules.finite(mark?.z)) {
      // It cannot be thrown further than a craft at jet speed would carry it.
      const dx = mark.x - x, dz = mark.z - z, reach = 20 + 130 * fallSeconds(height + 30, vy);
      const k = Math.min(1, reach / Math.max(0.001, Math.hypot(dx, dz)));
      x += dx * k; z += dz * k;
    }
    const angle = random() * Math.PI * 2, off = Math.sqrt(random()) * height * Tuning.raptorThumperScatter;
    x = inside(x + Math.cos(angle) * off); z = inside(z + Math.sin(angle) * off);
    const y = World.groundHeight(terrain, x, z);
    craft.thumper = false;
    vehicles.announce();
    return {
      from: { x: craft.x, y: craft.y, z: craft.z }, to: { x, y, z },
      vy, seconds: Math.max(0.2, fallSeconds(craft.y - y, vy)),
      broken: surfaceAt(x, z) !== 'sand', // it needs sand to stand in
    };
  }

  // Secondary weapons are simulated here. The pilot supplies an aim vector only.
  const active = new Map();
  let serial = 0;
  const ground = (x, z) => World.groundHeight(terrain, x, z);
  const obstacle = (p, d, range) => City.hit(terrain.city, p, d, range);
  function harvesterTarget() {
    const h = getHarvester();
    return h && h.phase !== 'lost' ? Harvester.target(h, Harvester.attitude(h, ground)) : null;
  }

  // Only accept a client impact if its stored shot or equipped beam reaches the hull.
  function strikeHarvester(player, kind, shotId, now = Date.now()) {
    const t = harvesterTarget();
    if (!t || !player || player.health <= 0) return;
    const gun = kind === 'raptorGuns';
    const shot = gun ? vehicles.craftOf(player)?.shots?.find(s => s.id === shotId) : player.shot;
    if (!gun && (player.vehicle || !['maula', 'lasgun'].includes(kind))) return;
    const laser = kind === 'lasgun';
    if (laser ? !player.beamEnd : !shot?.direction) return;
    const source = laser ? player : shot;
    const origin = gun ? shot : Kit.footOrigin(source, source.crouching);
    let d = shot?.direction;
    if (laser) {
      const end = player.beamEnd;
      const length = Math.hypot(end.x-origin.x, end.y-origin.y, end.z-origin.z);
      if (!length) return;
      d = { x: (end.x-origin.x)/length, y: (end.y-origin.y)/length, z: (end.z-origin.z)/length };
    }
    const entry = t.intersect(origin, d, gun ? Tuning.raptorGunRange : laser ? Tuning.lasgunRange : 90, 1);
    if (entry == null) return;
    const point = { x: origin.x+d.x*entry, y: origin.y+d.y*entry, z: origin.z+d.z*entry };
    if (gun) {
      if (reaches(player, shotId, [point], 2, now)) Harvester.damage(t.machine, Tuning.raptorGunHullDamage);
    } else {
      const victim = { ...point, y: point.y - 2.56, id: t.id, health: t.machine.health };
      Harvester.damage(t.machine, Rules.hit(player, victim, kind, terrain, now));
    }
  }

  function targets() {
    const list = [];
    const machine = harvesterTarget();
    if (machine) list.push(machine);
    for (const c of vehicles.combatants) {
      if (c.down) continue;
      const floor = c.y ?? (c.id === 'arrakeen' ? Kit.field.y : ground(c.x, c.z));
      list.push({ id: c.id, hull: c, x: c.x, y: floor + Tuning.raptorHullHeight * c.frame.size / 2,
        bodyY: floor + Tuning.raptorSkidOffset * c.frame.size, z: c.z, yaw: c.yaw });
    }
    for (const p of players.values()) {
      if (!p.vehicle && p.health > 0) list.push({ id: p.id, player: p, x: p.x, y: p.y + (p.crouching ? 1.76 : 2.6), z: p.z });
    }
    return list;
  }
  function resolve(p, result, list) {
    active.delete(p.id);
    const hit = result.hit;
    broadcast('thopterImpact', { id: p.id, x: p.x, y: p.y, z: p.z, expired: result.expired, blocked: result.blocked, hit: hit?.id, contact: result.contact });
    if (result.expired) return;
    for (const t of list) {
      const amount = Kit.damage(p, hit, t, result.contact);
      if (!amount || (t !== hit && !Rules.visible(terrain, p, t))) continue;
      if (t.machine) {
        Harvester.damage(t.machine, amount);
      } else if (t.hull) {
        vehicles.damage(t.hull, amount, p.owner, p.kind);
        if (Kit.projectiles[p.kind].rocket && !t.hull.down) {
          const impulse = Kit.missileImpulse(p, hit, t, amount);
          if (t.hull.patrol || t.hull.mode !== 'landed') Kit.addKick(t.hull, impulse);
          // Scouts transmit their actual attitude and position in patrol snapshots.
          if (!t.hull.patrol) broadcast('thopterImpulse', { id: t.id, impulse });
        }
      } else if (p.kind === 'lasgun' && t.player.shieldActive) detonate(t.player, p.owner);
      else hurt(t.id, amount, p.owner, p.kind, { from: Kit.cameFrom(p, t === hit) });
    }
  }
  // Clients send aim only. Team, muzzle, ammunition, lock and impact are
  // authoritative, just as for weapons mounted on a craft.
  function fireOnFoot(player, d, now, weapon) {
    if (!player || player.vehicle || player.boatId || player.health <= 0 || player.equipped !== weapon ||
        World.isInsideHeighliner(player.x, player.y, player.z) ||
        !Rules.record(d) || ![d.x, d.y, d.z].every(Rules.finite) ||
        Math.abs(Math.hypot(d.x, d.y, d.z) - 1) > .01) return false;
    const launcher = weapon === 'launcher';
    const ammo = launcher ? 'rockets' : 'rifleAmmo';
    const ready = launcher ? 'nextRocketAt' : 'nextRifleAt';
    if (!player[ammo] || now < player[ready]) return false;
    const spec = launcher ? Kit.launcher(player.team) : Kit.rifle;
    const origin = Kit.footOrigin(player, player.crouching);
    const p = Kit.footShot(player.id, origin, d, ++serial, spec.kind ?? 'rifle', spec.turn ? targets() : [],
      visibleFromWeapon);
    player[ammo]--;
    player[ready] = now + spec.interval * 1000;
    active.set(p.id, p);
    broadcast('thopterLaunch', p);
    return true;
  }
  const fireRifle = (player, d, now = Date.now()) => fireOnFoot(player, d, now, 'rifle');
  const fireRocket = (player, d, now = Date.now()) => fireOnFoot(player, d, now, 'launcher');
  function special(player, direction, now = Date.now()) {
    const craft = flyingCraft(player);
    if (!craft || !craft.payload || now < craft.nextSpecial || !validAim(craft, direction)) return false;
    const list = targets();
    if (craft.weapon === 'lasgun' && (craft.shield.active || now < player.reactionUntil)) return false;
    const p = Kit.launch(craft, direction, list, ++serial, visibleFromWeapon);
    craft.payload--;
    craft.nextSpecial = now + Kit.weapons[p.kind].interval * 1000;
    player.gunsAt = now;
    broadcast('thopterLaunch', p);
    if (p.kind === 'lasgun') resolve(p, Kit.advance(p, 0, list, ground, obstacle), list);
    else active.set(p.id, p);
    return true;
  }
  function tick(dt) {
    if (!active.size) return;
    const list = targets();
    for (const p of active.values()) {
      const result = Kit.advance(p, dt, list, ground, obstacle);
      if (result) resolve(p, result, list);
    }
  }
  return { strikeHarvester, fire, hitPlayer, hitCraft, groundHit, noise, drop, fireRifle, fireRocket, special, tick,
    snapshot: () => Array.from(active.values()), reset: () => active.clear() };
}

module.exports = { createRaptorWeapons };
