// Server side of the Raptor Scout's weapons: the nose guns and the thumper slung under the hull.
// The page asks to fire, reports hits and picks where to drop; everything is checked here against
// where the server has the craft. The page's half is client/raptor-weapons.js and the numbers are
// in tuning.js.
const World = require('./world');
const Rules = require('./game-rules');
const Tuning = require('./tuning');

const LATENCY = 0.25;        // seconds of leeway on a dart's flight time
const SHOTS_KEPT = 24;       // darts that may still hit something
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

// Seconds to fall `drop` units when let go at vertical speed vy (up is positive).
const fallSeconds = (drop, vy) => (vy + Math.sqrt(vy * vy + 2 * Tuning.raptorThumperGravity * Math.max(0, drop))) / Tuning.raptorThumperGravity;

function createRaptorWeapons({ terrain, vehicles, surfaceAt }) {
  const flyingCraft = player => {
    const craft = player && player.health > 0 ? vehicles.craftOf(player) : null;
    return craft?.armed && !craft.down && craft.mode !== 'landed' ? craft : null;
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

  // One dart. Returns the shot, or null when the guns cannot fire there or yet.
  function fire(player, data, now = Date.now()) {
    const craft = flyingCraft(player);
    const d = data?.direction;
    if (!craft || !Number.isInteger(data.shot) || !Rules.record(d) || !['x', 'y', 'z'].every(k => Rules.finite(d[k]))) return null;
    if (Math.abs(Math.hypot(d.x, d.y, d.z) - 1) > 0.01) return null;
    // The guns turn a little in their mount, no further. The leeway covers a move still on its way.
    if (Math.abs(wrap(Math.atan2(d.x, d.z) - craft.yaw)) > Tuning.raptorGunYaw + 0.15) return null;
    const pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
    if (pitch > Tuning.raptorGunUp + 0.05 || pitch < -Tuning.raptorGunDown - 0.05) return null;
    cool(craft, now);
    // Darts bunch up on the way here, so the rate is judged over a few of them.
    const interval = 1000 / Tuning.raptorGunRate;
    const due = Math.max(craft.nextDartAt ?? 0, now - interval * 3);
    if (craft.jammed || now < due - interval) return null;
    craft.nextDartAt = due + interval;
    craft.heat = Math.min(1, (craft.heat ?? 0) + Tuning.raptorGunHeat);
    if (craft.heat >= 1) craft.jammed = true;
    craft.firedAt = craft.heatAt = now;
    player.gunsAt = now;
    const shot = {
      id: data.shot, at: now, direction: { x: d.x, y: d.y, z: d.z },
      x: craft.x + Math.sin(craft.yaw) * Tuning.raptorGunForward, y: craft.y + Tuning.raptorGunHeight,
      z: craft.z + Math.cos(craft.yaw) * Tuning.raptorGunForward,
    };
    craft.shots = [...(craft.shots || []), shot].slice(-SHOTS_KEPT);
    return shot;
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
      // visible() looks from chest height, so start both ends that much lower.
      if (!Rules.visible(terrain, { ...shot, y: shot.y - 3.3 }, { ...p, y: p.y - 3.3 })) continue;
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
    const y = (target.y ?? World.groundHeight(terrain, target.x, target.z)) + Tuning.raptorHullHeight / 2;
    const points = [-10, -5, 0, 5, 10].map(a => ({ x: target.x + Math.sin(target.yaw) * a, y, z: target.z + Math.cos(target.yaw) * a }));
    return reaches(player, shotId, points, 10, now) ? Tuning.raptorGunHullDamage : 0;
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

  return { fire, hitPlayer, hitCraft, groundHit, noise, drop };
}

module.exports = { createRaptorWeapons };
