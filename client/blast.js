// Blast damage in solo play: a craft blowing up, and what a round or rocket does to a bot's shield.
// Online, the server works these out (server.js, raptor-weapons.js) from the same numbers.
import { flight, player, sfx, shieldedDummies } from "./main.js";
import { getAllTrainingDummies } from "./maula.js";
import { npcs } from "./npcs.js";
import { exposedPlayer } from "./raider.js";
import { mp, state } from "./state.js";
import { hitTarget } from "./targets.js";
import * as THREE from "three";

const kit = globalThis.ThopterKit;

const at = new THREE.Vector3();

// The local player on foot is caught in a blast. A personal shield does not stop it.
export function blastPlayer(amount, kind = "explosion") {
  if (!(amount > 0) || !exposedPlayer()) return;
  state.playerHealth = Math.max(0, state.playerHealth - amount);
  state.damageFlashTimer = state.directHitNoticeTimer = 0.24;
  sfx.hitSoft.play({ volumeMultiplier: 0.88 });
  if (!state.playerHealth) {
    state.killedByRaider = kind;
    state.holtzmanDeathTimer = 2;
    player.userData.velocity.set(0, 0, 0);
  }
}

// A craft has blown up at position.
export function soloWreckBlast(position, craft, cause) {
  if (mp.connected || !kit.wreckBlasts(cause)) return;
  blastPlayer(kit.wreckBlast(player.position.distanceTo(position)).foot);
  for (const bot of [...getAllTrainingDummies(), ...shieldedDummies, ...npcs]) {
    if (!bot || bot.dead) continue;
    bot.targetPivot.getWorldPosition(at);
    const foot = kit.wreckBlast(at.distanceTo(position)).foot;
    if (foot) hitTarget(bot, 1, foot, { bypassShield: true, deathKind: "explosion" });
  }
  for (const other of flight.combatants) {
    if (other === craft || other.down) continue;
    const hull = kit.wreckBlast(other.model.group.position.distanceTo(position)).hull;
    if (hull) flight.strike(other, "explosion", hull);
  }
}

// A round or rocket meets a bot's raised shield. Returns the damage that gets through.
export function wearBotShield(bot, kind, amount) {
  const wear = kit.shieldWear(kind, bot.shieldCharge ?? 1, amount);
  bot.shieldCharge = wear.charge;
  bot.shieldLastHitAt = state.elapsed;
  bot.shieldHitFlash = 1;
  if (wear.broken) {
    bot.shieldActive = false;
    if (bot.shieldSphere) bot.shieldSphere.visible = false;
    sfx.shieldToggle.play({ volumeMultiplier: 0.8, playbackRate: 0.7 });
  }
  return wear.damage;
}
