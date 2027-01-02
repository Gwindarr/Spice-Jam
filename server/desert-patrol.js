// Multiplayer foot patrol encounters. Route selection is independent of visibility.
const World = require('../shared/world');
const Kit = require('../shared/thopter-kit');
const Rules = require('./game-rules');
const bases = [...Object.values(World.CONFIG.bases), Kit.field];
const outside = p => bases.every(b => Math.hypot(p.x - b.x, p.z - b.z) > 400);

function createDesertPatrol({ players, terrain, protectedPlayer, riding, random = Math.random }) {
  const bodies = new Map();
  let elapsed, route, spotted, attacker, retaliation, delay;
  function reset() {
    elapsed = retaliation = 0;
    delay = 90 + random() * 60; // seconds of walking on open sand
    route = attacker = null;
    spotted = false;
    bodies.clear();
  }
  reset();

  function eligible(p) {
    return p && p.team === 'fremen' && p.health > 0 && !p.vehicle && !p.boatId &&
      !p.swimming && !riding(p.id) && !protectedPlayer(p) && !World.onCaladan(p.x, p.z) && outside(p);
  }
  function approach(dt) {
    const walkers = [...players.values()].filter(p => p.surfaceType === 'sand' && eligible(p));
    elapsed = walkers.length ? elapsed + dt : 0;
    if (elapsed < delay) return;
    const p = walkers[Math.floor(random() * walkers.length)];
    return routeOver(p);
  }
  function routeOver(p) {
    route = { x: p.x, y: p.y, z: p.z, yaw: random() * Math.PI * 2 };
    return route;
  }
  function hit(id) {
    if (!route) return;
    attacker = id;
    retaliation = 6;
  }
  function scan(wing, dt) {
    retaliation = Math.max(0, retaliation - dt);
    let best = Infinity, target;
    for (const p of players.values()) {
      if (!eligible(p)) continue;
      const provoked = retaliation > 0 && p.id === attacker;
      if (p.cloakUntil > Date.now()) continue;
      for (const c of wing) {
        if (c.down) continue;
        const dx = p.x - c.x, dz = p.z - c.z, range = Math.hypot(dx, dz);
        if (range > (provoked ? 850 : 320)) continue;
        if (!provoked && (!spotted || range > 65) && dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw) < range * .35) continue;
        const score = provoked ? -1 : range;
        if (score >= best || !Rules.visible(terrain, c, p)) continue;
        best = score;
        target = bodies.get(p.id) || { infantry: true, id: p.id };
        bodies.set(p.id, target);
        update(target);
      }
    }
    if (target) spotted = true;
    return target;
  }
  // Projectiles still travel after concealment. Follow the actual body for collision only.
  function update(body) {
    const p = players.get(body.id);
    if (!p || p.health <= 0 || p.vehicle || p.boatId || riding(p.id)) return false;
    Object.assign(body, { x: p.x, y: p.y + (p.crouching ? 1.4 : 2.56), z: p.z });
    return true;
  }
  return { reset, approach, routeOver, hit, scan, update, canSee: (c, body) => Rules.visible(terrain, c, players.get(body.id)), get active() { return !!route; },
    get searching() { return spotted; }, get provoked() { return retaliation > 0; } };
}
module.exports = { createDesertPatrol };
