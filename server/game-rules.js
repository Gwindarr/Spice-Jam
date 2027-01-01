const World = require('../shared/world');
const Tuning = require('../shared/tuning');
const Kit = require('../shared/thopter-kit');
const City = require('./city-collision');
const WEAPONS = new Set(['knife', 'maula', 'lasgun', 'rifle', 'launcher']);
const WORLD_EDGE = World.CONFIG.walkLimit;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
// Units above the dunes a player may be: in open desert, with a lift belt, and on or falling
// from a rock formation (within CLIMB_REACH of a rock patch's edge).
const CEILING_OPEN = 28, CEILING_BELT = 95, CEILING_ROCK = 240, CLIMB_REACH = 90;
// Thopter speed includes headroom for sideways movement during a turn.
const FOOT_SPEED = Tuning.playerSpeed * Tuning.playerRunMultiplier, RAPTOR_SPEED = 115, LIGHTER_SPEED = 175;
// A Fremen cloth wing: cruise, dive and tail wind, and the most a ridge can lift it in a second.
const GLIDE_SPEED = 80, GLIDE_CLIMB = 34, GLIDE_RUN_OUT = 5000;
const RAPTOR_MODES = new Set(['landed', 'glide', 'hover', 'jet']);
const nearRock = (terrain, at) => terrain.rockPatches.some(p => Math.hypot(at.x - p.x, at.z - p.z) < p.radius + CLIMB_REACH);
// How far above the dunes a player on foot may be at this spot.
function footCeiling(player, at, terrain) {
  const base = nearRock(terrain, at) ? CEILING_ROCK : (player.team === 'harkonnen' ? CEILING_BELT : CEILING_OPEN);
  return Math.max(base, City.height(terrain.city, at) + 10);
}

function reset(player, now = Date.now()) {
  player.moveBudget = 3;
  player.cliffDescent = null;
  player.gliding = false;
  player.glideFall = null;
  player.glideUntil = 0;
  player.raptorSupport = null;
  player.raptorDeparture = null;
  player.lastMoveAt = now;
  player.harvest = null;
  player.lastKnifeAt = -Infinity;
  player.lastDartAt = -Infinity;
  player.lastLaserAt = now;
  player.reactionUntil = 0;
  player.laserCharge = 1;
  player.laserUpdatedAt = now;
  player.darts = Tuning.maulaMaxDarts;
  player.rifleAmmo = Tuning.rifleCapacity;
  player.nextRifleAt = 0;
  player.rockets = Kit.launcher(player.team).capacity;
  player.nextRocketAt = 0;
  player.shot = null;
  player.thumperUntil = 0;
  player.shieldCharge = 1;
  player.shieldUpdatedAt = now;
  player.serverSign = 0;
}

// Server-side shield battery. Drain is slightly under the client's and recharge uses the client's
// best (full daylight) rate, so an honest client is never cut off but a shield can't stay up forever.
const SHIELD_DRAIN = Tuning.shieldDrainRate * 0.85, SHIELD_RECHARGE = Tuning.shieldRechargeRate, SHIELD_MIN_ACTIVATE = Tuning.shieldMinActivateCharge;
function shield(player, wantOn, now = Date.now()) {
  const dt = Math.max(0, (now - player.shieldUpdatedAt) / 1000);
  player.shieldUpdatedAt = now;
  if (player.shieldActive) player.shieldCharge = Math.max(0, player.shieldCharge - dt * SHIELD_DRAIN);
  else player.shieldCharge = Math.min(1, player.shieldCharge + dt * SHIELD_RECHARGE);
  if (!wantOn) player.shieldActive = false;
  else if (player.shieldActive) player.shieldActive = player.shieldCharge > 0;
  else player.shieldActive = player.shieldCharge >= SHIELD_MIN_ACTIVATE;
  return player.shieldActive;
}

// Lower bound on worm noise/sign from what the server observes itself (mirrors the client's
// updateNoiseSystem with the quietest assumptions), so reporting zero doesn't hide a player.
function noiseFloor(player, dt, now = Date.now()) {
  const sand = player.surfaceType === 'sand';
  const speed = Math.hypot(player.vx || 0, player.vz || 0);
  const running = speed > Tuning.playerSpeed * 1.08;
  const movement = running ? Math.min(1, speed / Tuning.playerSpeed) * 0.6 : 0;
  const noise = Math.min(1, (sand ? 1 : Tuning.noiseRockMultiplier) * movement
    + ((player.spiceCarry || 0) > 0 ? Tuning.spiceCarryNoiseBonus : 0)
    + (player.harvest ? Tuning.spiceHarvestNoiseBonus : 0)
    + (player.lifting ? 0.7 : 0)
    + (player.flying ? 0.5 : 0) // beating wings carry through the sand
    + (now - (player.gunsAt || 0) < 700 ? Tuning.raptorGunOwnNoise : 0)
    + (player.shieldActive ? (sand ? Tuning.shieldNoiseBonusSand : Tuning.shieldNoiseBonusRock) : 0)) * 0.9;
  const exposure = Math.min(1, Math.max(0, (noise - Tuning.noiseSignThreshold) / (1 - Tuning.noiseSignThreshold)));
  const damp = (from, to, rate) => from + (to - from) * (1 - Math.exp(-rate * dt));
  if (!sand) player.serverSign = damp(player.serverSign, 0, Tuning.noiseSignRockDecayRate);
  else {
    const target = Math.max(Math.pow(exposure, Tuning.noiseSignExposureCurve), player.shieldActive ? Tuning.shieldSignFloorSand * 0.9 : 0);
    player.serverSign = damp(player.serverSign, target, target > player.serverSign ? Tuning.noiseSignRiseRate : Tuning.noiseSignDecayRate);
  }
  return { noise, sign: player.serverSign };
}

// The rider is still on foot. Check the claimed contact against a different
// player's accepted aircraft pose, with room for interpolation and wing bob.
// Only send the checked local coordinates on to other clients.
function hullContact(player, data, crafts) {
  const contact = data.raptorSupport;
  if (!record(contact) || player.vehicle) return null;
  const { id, x, y, z } = contact;
  const craft = crafts.find(c => c.id === id);
  // The Guild Lighter is the larger hull; the Dragonfly fits inside the Raptor's limits.
  const lighter = craft?.pad?.model === 'lighter';
  const size = craft?.frame?.size ?? 1;
  if (![x, y, z].every(finite) || Math.abs(x) > (lighter ? Tuning.lighterHullHalfWidth : Tuning.raptorHullHalfWidth * size) + 1.5 ||
      Math.abs(z) > (lighter ? Tuning.lighterHullHalfLength : Tuning.raptorHullHalfLength * size) + 2 || y < -1.5 || y > 5 * size) return null;
  if (!craft?.occupant || craft.occupant === player.id || craft.down || !finite(craft.y)) return null;
  const sin = Math.sin(craft.yaw), cos = Math.cos(craft.yaw);
  const dx = data.x - craft.x - (x * cos + z * sin);
  const dz = data.z - craft.z - (z * cos - x * sin);
  if (Math.hypot(dx, dz) > 8 || Math.abs(data.y - craft.y - Tuning.raptorSkidOffset * size - y) > 6 ||
      data.y > player.y + 7) return null;
  return { id, x, y, z };
}

function move(player, data, terrain, now = Date.now(), deckSpeed = 0, crafts = [], sandFlow = null) {
  if (!record(data) || !['x', 'y', 'z', 'rotY'].every(k => finite(data[k]))
      || !WEAPONS.has(data.equipped) || player.health <= 0
      || Math.abs(data.x) > WORLD_EDGE || Math.abs(data.z) > WORLD_EDGE) return false;
  const ground = World.groundHeight(terrain, data.x, data.z);
  // Height limit: players can climb tall rock formations, which the heightfield does not
  // include, and a lift belt carries Harkonnen through open air. Elsewhere stay near the dunes.
  const byRock = nearRock(terrain, data);
  // Flight limits apply only while the server itself has the player aboard a craft
  // (player.vehicle is set by boarding, never by the move payload).
  const isLighter = player.vehicle === 'lighter';
  const flying = player.vehicle === 'raptor' || isLighter;
  const onDeck = !flying && World.isOnHeighlinerDeck(data.x, data.y, data.z);
  if (data.y < ground - 5) return false;
  // Only Fremen carry the wing. It needs no ground under it, but it cannot climb faster than
  // rising air allows, so the claim is no way to rise straight up.
  const gliding = !flying && !onDeck && player.team === 'fremen' && data.gliding === true;
  const sinceMove = Math.max(0, (now - player.lastMoveAt) / 1000);
  if (gliding && data.y > Math.min(Tuning.raptorMaxElevation, player.y + 3 + GLIDE_CLIMB * Math.min(sinceMove, 0.5))) return false;
  // Someone who folds the wing high up falls from where they folded it.
  let glideFall = gliding ? { y: data.y, start: now } : player.glideFall;
  const support = hullContact(player, data, crafts);
  let departure = player.raptorDeparture;
  if (flying || support) departure = null;
  else if (player.raptorSupport) departure = { y: player.y, start: now };
  // A jump can carry both climb and jump speed. Bound the extra height by
  // a falling parabola anchored once at the last verified contact.
  const elapsed = departure ? (now - departure.start) / 1000 : Infinity;
  const leaving = departure && data.y <= departure.y + 6 + 46 * elapsed - 24 * elapsed ** 2;
  let descent = null;
  if (flying) {
    if (data.y > (isLighter ? World.HEIGHLINER.orbitalCeiling : Tuning.raptorMaxElevation)) return false;
  } else if (onDeck) {
    if (data.y > World.heighlinerFloor(data.x, data.y, data.z) + CEILING_OPEN) return false;
  } else if (gliding) {
    // Checked above.
  } else if (glideFall && data.y > ground + footCeiling(player, data, terrain)) {
    const seconds = (now - glideFall.start) / 1000;
    if (data.y > glideFall.y + 6 - 6 * Math.max(0, seconds - 1) ** 2) return false;
  } else if (!support && !leaving && data.y > ground + footCeiling(player, data, terrain)) {
    glideFall = null;
    // A person jumping off the Shield Wall can briefly be well above
    // the local limit. Anchor the falling ceiling to the last valid pose.
    descent = player.cliffDescent;
    if (!descent) {
      if (!World.Atlas.sample(terrain.atlas, player.x, player.z).cliff ||
          ground >= World.groundHeight(terrain, player.x, player.z)) return false;
      descent = { y: player.y, start: now };
    }
    const seconds = (now - descent.start) / 1000;
    if (data.y > descent.y + 6 - 25 * Math.max(0, seconds - 0.5) ** 2) return false;
  }
  const dt = Math.max(0, (now - player.lastMoveAt) / 1000);
  const carry = support || elapsed < 0.8 ? Tuning.raptorFootGripSpeed : 0;
  const craft = flying && crafts.find(c => c.occupant === player.id);
  // The wing's speed outlasts the wing: a pilot who folds it low and fast is still moving at
  // that speed through the drop and the landing run.
  const winged = gliding || glideFall || now < (player.glideUntil || 0);
  let limit = isLighter ? LIGHTER_SPEED : (flying ? RAPTOR_SPEED : winged ? GLIDE_SPEED : FOOT_SPEED + carry);
  if (craft?.armed) {
    // The server's own loadout determines the limit, including the faster Solo.
    limit = Kit.performance(craft).boost + 10;
    if (craft.fuel === 0) {
      if (craft.mode === 'landed' && data.vehicleMode !== 'landed') return false;
      // Leave room for the last second of momentum and uneven ground during auto-landing.
      if (now - craft.emptyAt > 1500) {
        limit = 12;
        if (data.y > Math.max(ground + 6, craft.emptyHeight + 5)) return false;
      }
    }
  }
  const speed = limit + deckSpeed;
  const available = Math.min(3 + speed * 0.35, player.moveBudget + dt * speed);
  // Only a server-confirmed missile can extend the flight budget. Discount
  // at most the displacement along this hit, without granting sideways speed.
  const kick = craft?.kick && Kit.stepKick(craft, dt);
  let travelled = distance(player, data);
  // Only the approach to the mouth can be carried by the sand. Never bank
  // extra speed to run away from the worm or carry it through the center.
  if (sandFlow) {
    const inward = distance(player, sandFlow.target) - distance(data, sandFlow.target);
    travelled -= Math.max(0, Math.min(inward, sandFlow.speed * Math.min(dt, 0.35)));
  }
  if (kick && travelled > 0) {
    const projection = ((data.x - player.x) * kick.dx + (data.z - player.z) * kick.dz) / travelled;
    travelled -= Math.max(0, Math.min(travelled, projection));
  }
  player.lastMoveAt = now;
  player.moveBudget = available;
  if (travelled > available) return false;
  player.moveBudget -= travelled;
  player.cliffDescent = descent;
  player.gliding = gliding;
  if (gliding) player.glideUntil = now + GLIDE_RUN_OUT;
  // The fall ends once they are back under the height anyone on foot may be at.
  player.glideFall = gliding || (glideFall && data.y > ground + footCeiling(player, data, terrain)) ? glideFall : null;
  player.raptorSupport = support;
  player.raptorDeparture = leaving && data.y > ground + 0.5 ? departure : null;
  player.lifting = !flying && !onDeck && !support && player.team === 'harkonnen' && !byRock && data.y > ground + 7;
  if (player.harvest && (distance(player.harvest, data) > 1.2 || !data.harvestActive)) player.harvest = null;
  return true;
}

// Terrain occlusion and a small allowance for interpolation/muzzle offsets.
function visible(terrain, a, b) {
  const length = distance(a, b);
  const start = a.y + (a.crouching ? 2 : 3.3);
  const dy = b.y + (b.crouching ? 2 : 3.3) - start;
  if (terrain.city) {
    const span = Math.hypot(length, dy);
    if (span > 0 && City.hit(terrain.city, { x: a.x, y: start, z: a.z },
      { x: (b.x - a.x) / span, y: dy / span, z: (b.z - a.z) / span }, span) !== null) return false;
  }
  const steps = Math.ceil(length / 3);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
    const y = start + dy * t;
    if (World.groundHeight(terrain, x, z) > y + 1) return false;
  }
  return true;
}

// Damage for hitting the ground at `speed`. The page (client/player/climbing.js) works it out the same way.
// Damage to a craft that flies into rock at this closing speed.
function crashDamage(speed) {
  if (!finite(speed) || speed <= Tuning.raptorCrashSafeSpeed) return 0;
  return (Math.min(speed, 140) - Tuning.raptorCrashSafeSpeed) * Tuning.raptorCrashDamagePerSpeed;
}

function fallDamage(speed, onSand = false) {
  if (!finite(speed) || speed <= Tuning.safeFallSpeed) return 0;
  return Math.min(100, (speed - Tuning.safeFallSpeed) * Tuning.fallDamagePerSpeed * (onSand ? Tuning.fallSandCushion : 1));
}

// Server allowances for reports arriving closer together or later than the
// simulated action. The reload interval and the hit window are independent.
const MIN_KNIFE_INTERVAL_MS = Tuning.knifeCooldown * 1000 - 20;
const MIN_DART_INTERVAL_MS = Tuning.maulaReloadDuration * 1000 - 100;
const MAX_DART_AGE_MS = Tuning.maulaProjectileLifetime * 1000 + 400;
const MAX_DART_DISTANCE = Tuning.maulaProjectileSpeed * Tuning.maulaProjectileLifetime + 2;
const MAX_LASGUN_DISTANCE = Tuning.lasgunRange + 5;

function fireDart(player, data, now = Date.now()) {
  if (World.isInsideHeighliner(player.x, player.y, player.z)) return false;
  if (player.health <= 0 || player.equipped !== 'maula' || !record(data.direction)
      || !['x', 'y', 'z'].every(k => finite(data.direction[k]))
      || player.darts <= 0 || now - player.lastDartAt < MIN_DART_INTERVAL_MS) return false;
  const magnitude = Math.hypot(data.direction.x, data.direction.y, data.direction.z);
  if (magnitude < .99 || magnitude > 1.01) return false;
  player.darts--;
  player.lastDartAt = now;
  player.shot = { x: player.x, y: player.y, z: player.z, crouching: player.crouching, direction: data.direction, at: now };
  return true;
}

function hit(player, target, type, terrain, now = Date.now(), random = Math.random) {
  if (!player || !target || player.id === target.id || player.health <= 0 || target.health <= 0) return 0;
  if (World.isInsideHeighliner(player.x, player.y, player.z) || World.isInsideHeighliner(target.x, target.y, target.z)) return 0;
  if (target.vehicle && (type === 'knife' || type === 'maula')) return 0;
  if (type === 'maula') {
    const shot = player.shot;
    if (!shot || now - shot.at > MAX_DART_AGE_MS) return 0;
    const dx = target.x - shot.x, dz = target.z - shot.z;
    const dy = target.y + (target.crouching ? 1.76 : 2.56) - (shot.y + (shot.crouching ? 2 : 3.3));
    const along = dx * shot.direction.x + dy * shot.direction.y + dz * shot.direction.z;
    const flight = Math.max(0, along / Tuning.maulaProjectileSpeed);
    const miss = Math.hypot(dx - along * shot.direction.x,
      dy - along * shot.direction.y + (Tuning.maulaProjectileGravity / 2) * flight * flight, dz - along * shot.direction.z);
    if (along < -2 || along > MAX_DART_DISTANCE || miss > 4 || now - shot.at + 180 < flight * 1000 || !visible(terrain, shot, target)) return 0;
    player.shot = null;
    return Tuning.maulaImpactDamage;
  }
  if (type !== player.equipped || !['knife', 'lasgun'].includes(type) || !visible(terrain, player, target)) return 0;
  const range = distance(player, target);
  const facing = Math.sin(player.rotY) * (target.x - player.x) + Math.cos(player.rotY) * (target.z - player.z);
  if (type === 'knife') {
    if (range > 7 || Math.abs(player.y - target.y) > 6 || facing < range * Math.cos(50 * Math.PI / 180)
        || now - player.lastKnifeAt < MIN_KNIFE_INTERVAL_MS) return 0;
    player.lastKnifeAt = now;
    return target.shieldActive ? Tuning.shieldedKnifeDamage(random) : Tuning.knifeDamage;
  }
  if (now < player.reactionUntil || range > MAX_LASGUN_DISTANCE || (range > 10 && facing < range * Math.cos(20 * Math.PI / 180))) return 0;
  const elapsed = Math.min(.1, Math.max(0, (now - player.lastLaserAt) / 1000));
  player.laserCharge = Math.min(1, player.laserCharge + Math.max(0, (now - player.laserUpdatedAt) / 1000 - .15) * Tuning.lasgunRechargeRate);
  player.laserUpdatedAt = now;
  player.lastLaserAt = now;
  const duration = Math.min(elapsed, player.laserCharge / Tuning.lasgunDrainRate);
  player.laserCharge = Math.max(0, player.laserCharge - duration * Tuning.lasgunDrainRate);
  return Tuning.lasgunDPS * duration;
}

module.exports = { footCeiling, RAPTOR_MODES, fallDamage, crashDamage, record, finite, WEAPONS, distance, reset, move, visible, fireDart, hit, shield, noiseFloor };
