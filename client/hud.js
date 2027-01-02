// On-screen meters, prompts and death feedback.
import * as THREE from "three";
import { CONFIG, IS_MOBILE } from "./config.js";
import { camera, climbing, flight, homeDepot, offlineTeam, operation, player, raptorWeapons, spiceObjective, thumper, updateRaceHud } from "./main.js";
import { canGlide } from "./player/glider.js";
import { npcKnifeHint } from "./weapons/knife.js";
import { MAX_RIDGE_LIFT } from "./world/arrakis/ridge-lift.js";
import { getClimbStyle, isHolstered } from "./player/movement.js";
import { getSynchronizedWorldTimeSeconds } from "./multiplayer/clock.js";
import { CALADAN, caladan, inCaladanWater } from "./world/planets.js";
import { getShieldHotspotStrength, isShieldOperational } from "./weapons/shield.js";
import { formatCycleTime } from "./effects/sky.js";
import { cloakStatus } from "./player/sand-cloak.js";
import { glider, keyState, mp, remotePlayers, state, ui, worm, wormRide } from "./state.js";
import { ridingTowardRock } from "./worms/worm-ride.js";
import { focusWorm } from "./worms/worm-fleet.js";
import { getDisplayedWormPhase, getDisplayedWormTimer, wormProximity } from "./worms/worm.js";

export function pushKillFeedMessage(message) {
  if (!ui.killFeed || !message) return;
  const row = document.createElement("div");
  row.className = "kill-feed-item";
  row.textContent = message;
  ui.killFeed.appendChild(row);
  while (ui.killFeed.children.length > 4) {
    ui.killFeed.removeChild(ui.killFeed.firstElementChild);
  }
  setTimeout(() => row.classList.add("fade"), 3600);
  setTimeout(() => row.remove(), 3920);
}

export function refreshHud(delta = 0) {
  const onCliff = player.userData.cliff === "grip" && climbing.state.mode === "hands";
  ui.reticle.hidden = onCliff || glider.active || flight.piloting;
  ui.ridgeHud.hidden = !glider.active || glider.ridgeLift < 0.1 || state.paused;
  if (!ui.ridgeHud.hidden) {
    const climb = player.userData.velocity.y;
    ui.ridgeValue.textContent = (climb > 0 ? "+" : "") + climb.toFixed(1) + " m/s";
    ui.ridgeHud.style.setProperty("--lift", glider.ridgeLift / MAX_RIDGE_LIFT);
  }
  // Hit durations are in simulation seconds, including on high-refresh displays.
  if (state.hitMarkerTimer > 0) {
    state.hitMarkerTimer = Math.max(0, state.hitMarkerTimer - delta);
    ui.hitMarker.style.opacity = state.hitMarkerTimer > 0 ? "1" : "0";
  } else if (ui.hitMarker.style.opacity !== "0") {
    ui.hitMarker.style.opacity = "0";
  }

  const horizontalSpeed = Math.hypot(player.userData.velocity.x, player.userData.velocity.z);
  const shiftActive = keyState.Shift || keyState.ShiftLeft || keyState.ShiftRight;
  const controlActive = keyState.Control || keyState.ControlLeft || keyState.ControlRight;
  const crouchActive = keyState.KeyC || controlActive;
  const runActive = shiftActive && !crouchActive;
  const moveMode = glider.active ? "Glide" : crouchActive ? "Crouch" : runActive ? "Run" : "Walk";
  const craft = flight.pilot?.armed ? flight.pilot : null;
  if (ui.hudCraft.dataset.model !== (craft?.modelType || "")) {
    ui.hudCraft.dataset.model = craft?.modelType || "";
    ui.hudCraft.textContent = craft?.label || "";
    ui.hudCraft.hidden = !craft;
  }
  const field = flight.pilot?.shield;
  ui.vehicleShield.hidden = !field;
  if (field) {
    const status = field.active ? "On" : ThopterKit.shieldReady(field) ? "Off" : "Wait";
    const control = flight.passenger ? "" : IS_MOBILE ? "Tap · " : "X · ";
    const percent = Math.ceil(field.charge * 100);
    ui.fieldLabel.textContent = control + "Shield " + status;
    ui.vehicleShield.disabled = flight.passenger;
    ui.vehicleShield.setAttribute("aria-pressed", String(field.active));
    ui.fieldValue.textContent = percent + "%";
    ui.fieldFill.style.width = percent + "%";
  }
  const shieldChargePercent = craft ? Math.ceil(craft.fuel) : Math.round(state.shieldCharge * 100);
  const shieldMeter = getShieldHotspotStrength(
    state.surfaceType,
    state.noiseLevel,
    state.signLevel,
    isShieldOperational()
  );
  const thumperStrength = thumper.active
    ? WormAttraction.thumperStrength(thumper.signal)
    : 0;
  const wormPhase = getDisplayedWormPhase();
  const strikeDistance = Math.hypot(player.position.x - state.wormTarget.x, player.position.z - state.wormTarget.z);
  const wormSize = mp.connected ? focusWorm().size : 1;
  const wormMeter = wormPhase !== "idle"
    ? wormProximity()
    : Math.max(state.signLevel, worm.noisePressure * wormProximity(worm.targetHotspot || worm.position), thumperStrength, shieldMeter);
  const harvestProgress = state.harvestNode
    ? Math.round(THREE.MathUtils.clamp(state.harvestTimer / CONFIG.spiceHarvestDuration, 0, 1) * 100)
    : 0;
  if (operation) operation.draw();
  else updateRaceHud({
    race: mp.connected && mp.race, team: mp.team, player, camera, state,
    nodes: spiceObjective.nodes, depot: homeDepot(), now: getSynchronizedWorldTimeSeconds(),
    riding: wormRide.active, progress: harvestProgress, cargo: craft?.cargo,
  });
  const maulaReloadProgress = Math.round(
    (1 - (state.maulaReloadTimer / CONFIG.maulaReloadDuration)) * 100
  );

  ui.hudDay.textContent = `Time ${formatCycleTime(state.dayTime)}`;
  ui.hudPhase.textContent = `Phase: ${state.cyclePhaseName}`;
  ui.hudSpeed.textContent = `Spd ${horizontalSpeed.toFixed(1)} ${moveMode}`;
  ui.hudPos.textContent = `Pos: (${player.position.x.toFixed(1)}, ${player.position.z.toFixed(1)})`;
  ui.hudSurface.textContent = `Surf ${state.surfaceType === "rock" ? "Rock" : state.surfaceType === "air" ? "Air" : "Sand"}`;
  ui.hudCargo.textContent = `Spice ${state.spiceCarry}/${CONFIG.spiceMaxCarry}`;
  ui.hudScore.textContent = getScoreLabel();
  if (craft) {
    const light = craft.weapon === "scout";
    ui.hudCargo.textContent = light ? "Scout" : ThopterKit.weapons[craft.weapon].name + " " + craft.payload;
    ui.hudScore.textContent = light ? "Light" : craft.weapon === "lasgun" && field.active ? "Locked"
      : raptorWeapons.cooldown > 0 ? raptorWeapons.cooldown.toFixed(1) + "s" : craft.payload ? "Ready" : "Empty";
    if (craft.weapon === "cargo" || craft.weapon === "transport") {
      ui.hudCargo.textContent = craft.weapon === "cargo"
        ? "Hold " + craft.cargo + "/" + ThopterKit.hold(craft.modelType, craft.thumper)
        : "Seats " + (craft.passengers.length + 1) + "/" + (ThopterKit.bays(craft.modelType, craft.thumper) + 1);
      ui.hudScore.textContent = Math.round(ThopterKit.performance(craft).kg) + " kg";
    }
  }
  const activePlume = spiceObjective.nodes.find(n => n.type === "plume" && n.active);
  ui.hudPlume.textContent = activePlume
    ? `Plume (${activePlume.x.toFixed(0)}, ${activePlume.z.toFixed(0)}) ${activePlume.remaining}/${activePlume.totalYield}`
    : "Plume —";
  if (glider.active) {
    ui.hudWeapon.textContent = Math.round(glider.speed) + " m/s";
  } else if (flight.piloting) {
    ui.hudWeapon.textContent = flight.passenger ? "Passenger" : craft ? "Guns " + craft.ammo : flight.pilot.label;
  } else if (state.equippedWeapon === "maula") {
    const maulaTotal = state.maulaReserveAmmo + (state.maulaLoaded ? 1 : 0);
    // The RLD meter already shows progress. Keep the count visible during the cycle.
    ui.hudWeapon.textContent = maulaTotal ? `Darts ${maulaTotal}/${CONFIG.maulaMaxDarts}` : "Darts empty";
  } else if (state.equippedWeapon === "lasgun") {
    ui.hudWeapon.textContent = "Lasgun";
  } else if (state.equippedWeapon === "rifle") {
    ui.hudWeapon.textContent = "Rifle " + state.rifleAmmo + "/" + CONFIG.rifleCapacity;
  } else if (state.equippedWeapon === "launcher") {
    ui.hudWeapon.textContent = state.launcher.name + " " + state.rockets + "/" + state.launcher.capacity;
  } else {
    ui.hudWeapon.textContent = "Knife";
  }
  ui.hudCargo.classList.toggle("active", craft ? Boolean(craft.payload || craft.cargo || craft.passengers.length) : state.spiceCarry > 0);
  ui.hudCargo.classList.toggle("harvesting", Boolean(state.harvestNode));
  const noiseHue = Math.round(170 - state.noiseLevel * 170);
  const signHue = Math.round(42 - state.signLevel * 42);
  const wormHue = Math.round(58 - wormMeter * 58);
  ui.healthLabel.textContent = flight.pilot ? "Hull" : "HP";
  ui.shieldLabel.parentElement.style.display = flight.isLighter ? "none" : "";
  ui.shieldLabel.textContent = craft ? "Fuel" : "Shd";
  const hpFraction = flight.pilot ? flight.pilot.health / flight.pilot.frame.hp : state.playerHealth / CONFIG.playerMaxHealth;
  const hpHue = Math.round(hpFraction * 120);
  ui.hudHealthValue.textContent = `${Math.round(hpFraction * 100)}%`;
  ui.healthFill.style.width = `${(hpFraction * 100).toFixed(1)}%`;
  ui.healthFill.style.backgroundColor = `hsl(${hpHue}, 85%, 42%)`;
  ui.hudShieldValue.textContent = `${shieldChargePercent}%`;
  ui.shieldFill.style.width = `${shieldChargePercent}%`;
  ui.shieldFill.style.backgroundColor = craft && craft.fuel <= 20 ? "#ff6544" : `hsl(${Math.round(182 + (shieldChargePercent * 0.28))}, 82%, 60%)`;
  ui.hudWormValue.textContent = `${Math.round(wormMeter * 100)}%`;
  ui.hudWormFillPlayer.style.width = `${(wormMeter * 100).toFixed(1)}%`;
  ui.hudWormFillPlayer.style.backgroundColor = `hsl(${wormHue}, 92%, 52%)`;
  if (state.maulaReloadTimer > 0) {
    ui.hudMaulaReloadMeter.style.display = "";
    ui.hudMaulaReloadValue.textContent = `${maulaReloadProgress}%`;
    ui.hudMaulaReloadFill.style.width = `${maulaReloadProgress}%`;
    ui.hudMaulaReloadFill.style.backgroundColor = "#d9b574";
  } else {
    ui.hudMaulaReloadMeter.style.display = "none";
  }
  ui.hudContextMeter.style.display = "none";
  if (glider.active) {
    ui.hudContextMeter.style.display = "";
    ui.hudContextLabel.textContent = "AGL";
    ui.hudContextValue.textContent = Math.round(glider.height) + "m";
    ui.hudContextFill.style.width = Math.min(100, glider.height / 2) + "%";
    ui.hudContextFill.style.backgroundColor = glider.height < 15 ? "#ffc777" : "#9edde2";
  } else if (flight.piloting && !flight.gunner) {
    ui.hudContextMeter.style.display = "none";
  } else if (flight.piloting) {
    const { heat, jammed } = raptorWeapons.status;
    ui.hudContextMeter.style.display = "";
    ui.hudContextLabel.textContent = jammed ? "Hot" : "Heat";
    ui.hudContextValue.textContent = `${Math.round(heat * 100)}%`;
    ui.hudContextFill.style.width = `${(heat * 100).toFixed(1)}%`;
    ui.hudContextFill.style.backgroundColor = jammed ? "#e0483c" : `hsl(${Math.round(45 - (heat * 30))}, 85%, 52%)`;
  } else if (state.harvestNode) {
    ui.hudContextMeter.style.display = "";
    ui.hudContextLabel.textContent = "Spc";
    ui.hudContextValue.textContent = `${harvestProgress}%`;
    ui.hudContextFill.style.width = `${harvestProgress}%`;
    ui.hudContextFill.style.backgroundColor = "#f0c860";
  } else if (climbing.state.energy < 0.995) {
    const climbPct = Math.round(climbing.state.energy * 100);
    ui.hudContextMeter.style.display = "";
    ui.hudContextLabel.textContent = getClimbStyle() === "belt" ? "Lift" : "Grip";
    ui.hudContextValue.textContent = `${climbPct}%`;
    ui.hudContextFill.style.width = `${climbPct}%`;
    ui.hudContextFill.style.backgroundColor = climbPct < 25 ? "#e0683c" : "#8fc7a0";
  } else if (state.equippedWeapon === "launcher") {
    const wait = Math.max(0, state.nextRocketAt - performance.now()) / 1000;
    ui.hudContextMeter.style.display = "";
    ui.hudContextLabel.textContent = "Rkt";
    ui.hudContextValue.textContent = !state.rockets ? "Empty" : wait ? wait.toFixed(1) + "s" : "Ready";
    ui.hudContextFill.style.width = (state.rockets ? Math.max(0, 1 - wait / state.launcher.interval) * 100 : 0) + "%";
    ui.hudContextFill.style.backgroundColor = state.launcher.turn ? "#ff765e" : "#8fcfd6";
  } else if (state.equippedWeapon === "lasgun") {
    const lasgunPct = Math.round(state.lasgunCharge * 100);
    const lasHue = Math.round(state.lasgunCharge * 190);
    ui.hudContextMeter.style.display = "";
    ui.hudContextLabel.textContent = "Las";
    ui.hudContextValue.textContent = `${lasgunPct}%`;
    ui.hudContextFill.style.width = `${(state.lasgunCharge * 100).toFixed(1)}%`;
    ui.hudContextFill.style.backgroundColor = `hsl(${lasHue}, 85%, 48%)`;
  }
  ui.noiseFill.style.width = `${(state.noiseLevel * 100).toFixed(1)}%`;
  ui.noiseFill.style.backgroundColor = `hsl(${noiseHue}, 78%, 46%)`;
  ui.signFill.style.width = `${(state.signLevel * 100).toFixed(1)}%`;
  ui.signFill.style.backgroundColor = `hsl(${signHue}, 88%, 48%)`;
  ui.wormFill.style.width = `${(wormMeter * 100).toFixed(1)}%`;
  ui.wormFill.style.backgroundColor = `hsl(${wormHue}, 92%, 52%)`;
  const knifeHint = state.equippedWeapon === "knife" && !flight.piloting && !isHolstered()
    && state.playerHealth > 0 && !state.pvpDead && npcKnifeHint();
  if (state.lasgunReport && performance.now() < state.lasgunLockUntil + 850) {
    ui.hudStatus.textContent = state.lasgunReport;
  } else if (craft) {
    const field = ThopterKit.field;
    const base = operation?.homePad ?? GameWorld.RAPTOR_PADS.find(p => p.id === (mp.team || "fremen"));
    const range = p => Math.hypot(p.x - player.position.x, p.z - player.position.z);
    const home = craft.cargo > 0 || (craft.fuel <= 20 && range(base) < range(field));
    const dest = home ? base : field;
    const angle = craft.yaw - Math.atan2(dest.x - player.position.x, dest.z - player.position.z);
    const arrow = "↑↗→↘↓↙←↖"[(Math.round(angle * 4 / Math.PI) % 8 + 8) % 8];
    const metres = range(dest);
    const distance = metres >= 1000 ? (metres / 1000).toFixed(1) + " km" : Math.round(metres) + " m";
    ui.hudStatus.textContent = raptorWeapons.aimingDrop ? "Release to drop · Red breaks on rock"
      : craft.cargo ? arrow + " Deliver at home pad · " + distance
      : craft.weapon === "cargo" && craft.mode === "landed" ? "Board with spice to load the hold"
      : craft.weapon === "transport" && craft.mode === "landed" ? (mp.connected ? "Teammates board with E" : "Passenger seats · Multiplayer")
      : flight.workshop ? "Arrakeen · Choose a loadout"
      : arrow + (home ? " Home pad · " : " Arrakeen outfitter · ") + distance;
  } else if (glider.active) {
    const flare = glider.height < 16 && glider.age > 0.6 && player.userData.velocity.y < 0;
    ui.hudStatus.textContent = flare ? (IS_MOBILE ? "Pull back to flare" : "Hold S to flare")
      : IS_MOBILE ? "Steer · Pull back to brake" : "W follows your view, up and down · A/D bank · C dive · S brake · Space fold";
  } else if (wormRide.active) {
    const leap = glider.enabled && !mp.connected
      ? (IS_MOBILE ? "Hold Leap to glide" : "E off · hold Space to glide")
      : (IS_MOBILE ? "Tap Leap" : "E or Space to get off");
    ui.hudStatus.textContent = ridingTowardRock()
      ? `Rock ahead · turn or leap! · ${Math.ceil(wormRide.left)}s · ${leap}`
      : wormRide.noteTimer > 0 ? `${wormRide.note} · ${Math.ceil(wormRide.left)}s left`
      : wormRide.left < CONFIG.wormTireSeconds ? `Worm tiring · ${Math.ceil(wormRide.left)}s · eat spice or get off · ${leap}`
      : `${Math.ceil(wormRide.left)}s · Eat spice for more · Look to steer · ${IS_MOBILE ? "stick" : "W/S/Shift"} speed · ${leap}`;
  } else if (caladan.world?.active && !flight.piloting) {
    const { x, y, z } = player.position;
    const inCove = caladan.world.cove.within(x - CALADAN.x, z - CALADAN.z);
    let hint = "Caladan";
    if (player.userData.sailing) hint = "Patrol boat";
    else if (player.userData.shore) hint = "Climbing out";
    else if (player.userData.swimming || inCaladanWater(x, z, y)) {
      hint = inCove ? "Swim to the lit steps beside the skiff" : "Face the shore · Hold jump to climb out";
    } else if (inCove) hint = "Smugglers’ Cove · Boat at pier";
    else if (caladan.world.harbour.onApron(x - CALADAN.x, z - CALADAN.z)) hint = "Raptor west · Boat east · Guild at gold ring";
    ui.hudStatus.textContent = hint;
  } else if (state.nearDepot && state.spiceCarry > 0) {
    ui.hudStatus.textContent = "At Sietch Bank — Press E to deposit";
  } else if (wormRide.canMount) {
    ui.hudStatus.textContent = "Press E to ride the worm";
  } else if (wormRide.chase > 0) {
    ui.hudStatus.textContent = `The worm is leaving · run to it and press E to ride · ${wormRide.chase}m`;
  } else if (wormRide.noteTimer > 0) {
    ui.hudStatus.textContent = wormRide.note;
  } else if (["warning", "breach"].includes(wormPhase) && strikeDistance < CONFIG.wormPullRadius * wormSize && state.surfaceType === "sand") {
    const maw = wormPhase === "breach" && CONFIG.wormBreachDuration - getDisplayedWormTimer()
      > CONFIG.wormStrikeDelay + CONFIG.wormStrikeWindow;
    const radius = (maw ? CONFIG.wormMawRadius : CONFIG.wormKillRadius) * wormSize;
    ui.hudStatus.textContent = strikeDistance <= radius
      ? (maw ? "Inside the maw · run!" : "Worm strike · run!")
      : "Sand collapsing · sprint and jump away";
  } else if (player.userData.cloakUntil) {
    ui.hudStatus.textContent = cloakStatus(player.userData);
  } else if (keyState.KeyV && getClimbStyle() === "hands") {
    ui.hudStatus.textContent = state.shieldActive ? "F to lower shield before hiding"
      : state.surfaceType !== "sand" ? "Hide on open sand"
      : horizontalSpeed >= .5 ? "Stop moving to hide" : cloakStatus(player.userData);
  } else if (knifeHint) {
    ui.hudStatus.textContent = knifeHint;
  } else if (canGlide(true)) {
    const jump = IS_MOBILE ? "Jump" : "Space";
    if (!player.userData.grounded) ui.hudStatus.textContent = "Tap " + jump + " to glide";
    else ui.hudStatus.textContent = "Hold " + jump + " to glide · " +
      (IS_MOBILE ? "Ease stick to descend" : "C + W to descend");
  } else if (player.userData.cliff === "edge") {
    ui.hudStatus.textContent = getClimbStyle() === "belt" ? "Drop · Hold jump for lift"
      : IS_MOBILE ? "Ease stick forward to descend" : "Cliff · Hold C + W to descend";
  } else if (player.userData.cliff === "wall") {
    ui.hudStatus.textContent = getClimbStyle() === "belt" ? "Hold jump for lift" : "Jump toward rock to climb";
  } else if (onCliff) {
    ui.hudStatus.textContent = IS_MOBILE ? "Pull back to descend · Jump to leap"
      : player.userData.velocity.y < 0 ? "Descending · Release to hang" : "W up · S down · Space to leap";
  } else if (state.spawnProtectionTimer > 0) {
    ui.hudStatus.textContent = `Spawn shield ${state.spawnProtectionTimer.toFixed(1)}s`;
  } else if (state.harvestNode) {
    ui.hudStatus.textContent = "Harvesting spice";
  } else if (state.spiceCarry >= CONFIG.spiceMaxCarry) {
    ui.hudStatus.textContent = state.surfaceType === "rock" ? "Bag full — deposit" : "Bag full — get to rock";
  } else if (state.spiceCarry > 0) {
    ui.hudStatus.textContent = state.surfaceType === "rock" ? "Spice secured — find bank" : "Carry spice to the bank";
  } else if (state.shieldActive && state.surfaceType === "sand") {
    ui.hudStatus.textContent = "Shield draws worms";
  } else if (state.interactHint.includes("Press E to enter")) {
    ui.hudStatus.textContent = state.interactHint;
  } else if (state.canHarvest) {
    ui.hudStatus.textContent = "Hold E to harvest";
  } else if (state.equippedWeapon === "launcher" && !state.holstered) {
    ui.hudStatus.textContent = !state.rockets ? "Empty · Deposit spice to refill"
      : (state.launcher.turn ? "Guided · Aim at aircraft for lock" : "Unguided · Aim at the lead marker");
  } else {
    ui.hudStatus.textContent = player.userData.raptorContact && state.surfaceType === "rock"
      ? "Craft hull" : state.surfaceType === "rock" ? "Rock is safe"
      : !IS_MOBILE && state.surfaceType === "sand" && getClimbStyle() === "hands" && horizontalSpeed < .5
        ? cloakStatus(player.userData) : "Open sand";
  }
}

export function refreshDeathFeedback() {
  const recovering = state.wormCrushed || state.wormPhase === "recover";
  ui.deathFlash.classList.toggle("worm-death", recovering || state.wormPhase === "devour");
  ui.deathFlash.classList.toggle("worm-return", recovering);
  ui.deathFlash.classList.toggle("worm-arrival", state.wormRecoveryTimer > 0);
  const base = (mp.team ?? offlineTeam) === "harkonnen" ? "Harkonnen base" : "Fremen base";
  if (state.holtzmanDeathTimer > 0) {
    // Leaves the body in view first, then closes in before the respawn.
    ui.deathFlash.style.opacity = `${(0.9 - 0.5 * Math.min(1, state.holtzmanDeathTimer / 0.8)).toFixed(3)}`;
    if (state.killedByRaider === "patrol") {
      ui.deathText.textContent = "Killed by a Harkonnen patrol";
      ui.deathHint.textContent = "Move across the line of fire, take cover or raise your shield";
      return;
    }
    if (state.killedByRaider) {
      ui.deathText.textContent = "Killed by a raider";
      ui.deathHint.textContent = state.killedByRaider === "knife" ? "Crysknife · Dodge the lunge"
        : state.killedByRaider === "rifle" ? "Rifle · Break line of sight or raise your shield"
          : "Fremen Lance · Stay clear of the impact";
      return;
    }
    if (state.deathByBlast) {
      ui.deathText.textContent = "Blown up";
      ui.deathHint.textContent = "You were too close to the blast";
      return;
    }
    if (state.deathByPatrol) {
      ui.deathText.textContent = "Shot down";
      ui.deathHint.textContent = "Harkonnen patrol · Strafe across bursts or boost clear";
      return;
    }
    ui.deathText.textContent = state.deathByStorm ? "Lost in the storm" : state.deathByFall ? "Fallen" : "Atomized";
    ui.deathHint.textContent = state.deathByStorm
      ? "The storm caught you in the open"
      : state.deathByFall
      ? "You hit the ground too hard"
      : state.lasgunReport && performance.now() < state.lasgunLockUntil + 1400
      ? state.lasgunReport
      : "Holtzman interaction — you were within the blast radius";
    return;
  }
  if (state.wormPhase === "devour" || recovering) {
    const timer = state.wormCrushed ? state.pvpDeathTimer : state.wormTimer;
    const seconds = Math.max(1, Math.ceil(timer - 0.001));
    ui.deathFlash.style.opacity = recovering ? "1" : "0.75";
    ui.deathText.textContent = state.wormCrushed ? "Crushed by a worm" : "Devoured";
    ui.deathHint.textContent = recovering ? `Respawning at ${base} in ${seconds}s` : "";
    return;
  }

  if (state.wormRecoveryTimer > 0) {
    const fade = state.wormRecoveryTimer / CONFIG.wormDevourMessageDuration;
    ui.deathFlash.style.opacity = `${Math.min(1, fade * 1.5)}`;
    ui.deathText.textContent = base;
    ui.deathHint.textContent = "Respawned";
    return;
  }

  ui.deathFlash.style.opacity = "0";
}

function getScoreLabel() {
  if (!mp.connected || !mp.team || !mp.scores) return `Bank ${state.spiceScore}`;
  const rival = mp.team === "fremen" ? "harkonnen" : "fremen";
  const name = (team) => (team === "fremen" ? "Fremen" : "Hark");
  return `${name(mp.team)} ${mp.scores[mp.team] ?? 0} · ${name(rival)} ${mp.scores[rival] ?? 0}`;
}

export function updatePlayerCount() {
  const count = remotePlayers.size + (mp.connected ? 1 : 0);
  let text = "";
  if (mp.connected) text = `Players ${count}/20`;
  else if (mp.sessionReplaced) text = "Playing in another tab";
  else if (mp.serverFull) text = "Server full · retrying";
  else if (mp.socket) text = "Reconnecting…";
  console.log("[MP] updatePlayerCount:", text, "connected:", mp.connected, "remote:", remotePlayers.size);
  ui.hudPlayerCount.textContent = text;
}
