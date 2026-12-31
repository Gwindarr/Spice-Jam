// The rival makes decisions here. Movement, harvest, damage, riding and scoring
// go through the same server rules as a human courier.
const World = require('./world');
const { distance } = require('./game-rules');

const WALK = 16, LOADED = 14;
const SIGHT = 560;
const EDGE = World.CONFIG.worldSize / 2 - 11;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

// Find a clear heading around nearby mesas. Keep the chosen side until the
// direct route clears so a head-on approach doesn't alternate left and right.
function steer(actor, goal, rocks, memory) {
  const heading = Math.atan2(goal.x - actor.x, goal.z - actor.z);
  const near = rocks.filter(p => distance(p, actor) < p.radius + 62
    && distance(p, goal) > p.radius + 12 && distance(p, actor) > p.radius + 4);
  const length = Math.min(distance(actor, goal), 40);
  const clear = angle => {
    const x = Math.sin(angle), z = Math.cos(angle);
    return near.every(p => {
      const dx = p.x - actor.x, dz = p.z - actor.z;
      const along = dx * x + dz * z;
      if (along <= 0) return true;
      const t = Math.min(along, length);
      return Math.hypot(dx - x * t, dz - z * t) >= p.radius + 10;
    });
  };
  if (clear(heading)) {
    memory.side = 0;
    return heading;
  }
  for (let i = 1; i <= 10; i++) {
    for (const side of memory.side ? [memory.side] : [1, -1]) {
      const turn = heading + side * i * Math.PI / 18;
      if (clear(turn)) {
        memory.side = side;
        return turn;
      }
    }
  }
  memory.side = 0;
  return heading;
}

function chooseField(actor, { nodes, bank, race, now, rocks, hotspots }) {
  const starter = nodes[actor.team === 'fremen' ? 0 : 1];
  const plume = nodes.find(n => n.reserved);
  const available = race.endsAt + 20 - now;
  const canDeliver = node => distance(actor, node) / WALK + 4.5 + distance(node, bank) / LOADED < available;
  // Both crews learn the bearing at the same announcement. Allow for travel
  // and a short wait at the second eruption if the first seam is exhausted.
  if (plume && now >= race.opensAt - 45 && canDeliver(plume)) {
    const arrival = now + distance(actor, plume) / WALK;
    if (plume.active || !race.wave || (race.wave === 1 && arrival >= race.surgeAt - 12)) return plume;
  }
  if (starter.active && distance(actor, starter) <= 145 && canDeliver(starter)) return starter;
  let best = null, bestScore = -Infinity;
  for (const field of nodes) {
    if (field.tutorial || field.reserved || !field.active || !canDeliver(field)) continue;
    const outward = distance(actor, field);
    if (outward > SIGHT) continue;
    const seconds = outward / WALK + 4.5 + distance(field, bank) / LOADED;
    const noisy = hotspots.some(h => distance(h, actor) <= 220 && distance(h, field) < 95);
    const cover = rocks.reduce((gap, p) => Math.min(gap, distance(p, field) - p.radius), 200);
    const score = field.remaining / (seconds + cover / 15) * (noisy ? 0.35 : 1);
    if (score > bestScore) { best = field; bestScore = score; }
  }
  return best;
}

function decide(actor, world) {
  const { now, race, bank, worm, rocks, inReach } = world;
  const memory = actor.brain;
  const carrying = actor.spiceCarry > 0;
  const goal = carrying ? bank : race.phase === 'run' ? chooseField(actor, world) : null;
  const wait = (action = 'waiting') => ({ action, speed: 0 });
  const walk = (action, target, speed, direct = false) => ({
    action, speed, target,
    heading: direct ? Math.atan2(target.x - actor.x, target.z - actor.z) : steer(actor, target, rocks, memory),
  });

  if (worm.riderId === actor.id) {
    if (!goal || race.phase === 'results' || distance(actor, goal) < 85) return wait('leaping');
    return { ...wait('riding'), yaw: steer(actor, goal, rocks, memory) + Math.PI };
  }
  if (race.phase === 'results') return wait();

  const strike = worm.phase === 'warning' || worm.phase === 'breach';
  const danger = strike && actor.surfaceType === 'sand' && distance(actor, worm.target) < 65;
  if (!danger) memory.alertAt = null;
  if (danger) {
    memory.alertAt ??= now;
    if (now - memory.alertAt >= 0.35) {
      const d = distance(actor, worm.target);
      if (d >= 46) return wait('evading');
      const dx = d > 0.1 ? (actor.x - worm.target.x) / d : 1;
      const dz = d > 0.1 ? (actor.z - worm.target.z) / d : 0;
      return walk('evading', { x: actor.x + 50 * dx, z: actor.z + 50 * dz }, carrying ? 22 : 25, true);
    }
  }

  if (!goal) return wait();
  const remaining = distance(actor, goal);
  if (carrying && remaining <= 5) return wait('banking');
  if (!carrying && remaining <= 4) return goal.active ? { ...wait('harvesting'), node: goal } : wait();

  // Run for the exposed plates only after the breach. A human can win the
  // seat during the reaction delay. Never divert from a short bank approach.
  if (worm.phase === 'idle' && worm.state === 'retreat' && !worm.riderId
      && remaining > 165 && (inReach || distance(actor, worm.position) < 85)) {
    if (inReach && worm.retreatTime >= 0.6) return wait('mounting');
    return walk('chasing', worm.position, carrying ? 22 : 25, true);
  }
  return walk(carrying ? 'returning' : 'outbound', goal, carrying ? LOADED : WALK);
}

function movement(actor, decision, terrain, dt) {
  const heading = decision.heading ?? actor.rotY;
  const step = decision.speed ? Math.min(decision.speed * dt, distance(actor, decision.target)) : 0;
  const x = clamp(actor.x + Math.sin(heading) * step, -EDGE, EDGE);
  const z = clamp(actor.z + Math.cos(heading) * step, -EDGE, EDGE);
  return {
    x, z, y: World.groundHeight(terrain, x, z), rotY: heading, equipped: 'knife',
    harvestActive: decision.action === 'harvesting',
  };
}

module.exports = { decide, movement };
