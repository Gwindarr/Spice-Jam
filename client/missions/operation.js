// Two sides of one solo encounter. The Harkonnen send aircraft to West
// Watch while Fremen infantry ambush the harvester.
import * as THREE from "three";
import { buildMachinery, buildWreck, safra, safraPad, watch, well, cut } from "../world/arrakis/strongholds.js";
import { isTerrainVisibleAt } from "../world/arrakis/terrain.js";
import { IS_MOBILE } from "../config.js";
import { createAmbush } from "./ambush.js";
import { emitNoiseHotspot } from "../worms/noise.js";

const range = (a,b) => Math.hypot(a.x - b.x, a.z - b.z);
const percent = c => Math.ceil(c.health * 100 / c.frame.hp);

export function createOperation({ scene, camera, player, flight, patrol, ordnance, dustFX, settlements, state, team }) {
  const imperial = () => team() === "harkonnen";
  const raptor = flight.crafts.find(c => c.id === "arrakeen");
  const dragonfly = flight.crafts.find(c => c.id === safraPad.id);
  function installation(site) {
    const model = buildMachinery(site);
    const size = site.sand ? 1.55 : .66;
    const hp = site.sand ? 240 : 160;
    const x = site.x, y = site.y, z = site.z + (site.sand ? 0 : 20);
    const skidOffset = GameTuning.raptorHullHeight * size / 2;
    model.group.position.set(x, y + skidOffset, z);
    const wreck = buildWreck(site);
    wreck.position.set(x,y,z);
    wreck.visible = false;
    scene.add(model.group, wreck);
    const hull = { id: "site-" + x, label: model.group.name, stationary: true,
      frame: {size,hp}, modelType: site.sand ? "crawler" : "generator", model, wreck,
      health: hp, down: false, shield: ThopterKit.newShield(), x,y,z,yaw: 0, skidOffset, mode: "landed" };
    hull.lights = settlements.models.find(m => m.site === site)?.group.getObjectByName("Lights");
    flight.combatants.push(hull);
    flight.solids.push(hull);
    return hull;
  }
  const west = installation(watch), east = installation(well), crawler = installation(cut);
  const targets = [west, east, crawler];
  const ambush = createAmbush({ crawler, player, ordnance, dustFX });
  const hud = document.getElementById("raceHud");
  const title = document.getElementById("raceTitle");
  const needle = document.getElementById("raceNeedle");
  const route = document.getElementById("raceRoute");
  const detail = document.getElementById("raceDetail");
  const marker = document.createElement("div");
  marker.id = "objectiveMarker";
  marker.hidden = true;
  document.body.append(marker);
  const pos = player.position, direction = new THREE.Vector3();
  let phase, guard, elapsed, nextNoise, finish, score;
  const found = new Set();

  function start() {
    const pad = raptor.pad;
    return imperial() ? {x:pad.x + 22, z:pad.z + 7, yaw:1.48}
      : {x:safra.x - 16, z:safra.z + 1.5, yaw:-Math.PI / 2};
  }
  function reset() {
    patrol.reset();
    ambush.reset();
    // A team change starts a fresh mission. In-flight rounds and planted
    // mines from the old side must not hit the restored objectives.
    ordnance.reset();
    for (const t of targets) {
      t.friendlyObjective = imperial() ? t === crawler : t !== crawler;
      t.health = t.frame.hp;
      t.down = false;
      t.wreck.visible = false;
      t.consumed = false;
      t.model.group.visible = true;
    }
    found.clear();
    guard = imperial() ? crawler : west;
    phase = "deploy";
    nextNoise = elapsed = score = 0;
    finish = "";
  }
  reset();
  const ended = () => phase === "lost" || phase === "won";
  const hostiles = () => imperial() ? [east,west] : [crawler];
  function end(won, summary) {
    if (ended()) return;
    phase = won ? "won" : "lost";
    finish = summary;
    if (won) {
      score = imperial() ? 12 : 10;
      state.spiceScore += score;
    }
    patrol.withdraw();
    ambush.withdraw();
  }
  function update(dt) {
    for (const t of targets) {
      if (t.lights) t.lights.visible = !t.down;
      const nearby = isTerrainVisibleAt(t.x,t.z,20,20);
      t.model.group.visible = nearby && !t.down;
      t.wreck.visible = nearby && t.down && !t.consumed;
      if (range(pos,t) < 150 && Math.abs(pos.y - t.y) < 200) found.add(t);
    }
    if (!state.hasPlayed || state.paused) return;
    ambush.update(dt);
    if (ended()) return;
    const lost = targets.find(t => t.friendlyObjective && t.down);
    if (lost) {
      end(false, lost.label + " destroyed");
      return;
    }
    if (phase === "deploy" && range(pos,guard) < (imperial() ? 385 : 230) && pos.y - guard.y < 400) {
      if (imperial()) ambush.start();
      else patrol.raid(guard, Math.PI / 2);
      phase = "defend";
    }
    if (phase === "defend") {
      elapsed += dt;
      const held = imperial() ? ambush.cleared || elapsed >= HarkonnenPatrol.duration
        : ["cleared", "leaving", "idle"].includes(patrol.phase);
      if (held) {
        ambush.withdraw();
        phase = "raid";
      }
    }
    if (phase === "raid" && hostiles().every(t => t.down)) {
      end(true, imperial() ? "Harvest secured" : "Both outposts held");
    }
    // Engines draw a worm's attention. A thumper on sand can take precedence.
    nextNoise -= dt;
    if (!crawler.down && range(pos,crawler) < 240 && nextNoise <= 0) {
      nextNoise = 2;
      emitNoiseHotspot("battle", crawler, .36, {radius: 225, ttl: 2.2});
    }
  }

  const write = (el, value) => { if (el.textContent !== value) el.textContent = value; };
  function draw() {
    marker.hidden = needle.hidden = true;
    hud.hidden = !state.hasPlayed || state.pvpDead || state.playerHealth <= 0;
    if (hud.hidden) return;
    hud.classList.toggle("final", phase === "lost");
    if (ended()) {
      write(title, phase === "won" ? "Mission complete" : "Mission failed");
      write(route, finish + (score ? " · +" + score + " spice" : ""));
      write(detail, IS_MOBILE ? "Tap to replay" : "Press R to replay or keep exploring");
      hud.classList.add("replay");
      return;
    }
    hud.classList.remove("replay");
    const atHome = range(pos,start()) < 88;
    const homeShip = imperial() ? raptor : dragonfly;
    let target = guard, instruction, note;
    let heading = imperial() ? "Harkonnen · Harvest escort" : "Fremen · Hold the pass";
    if (phase === "deploy") {
      instruction = imperial() ? "Reach the harvester" : "Reinforce West Watch";
      note = imperial() ? "Repel the raiders before they hit the crawler" : "Intercept the Harkonnen scouts";
      if (!flight.pilot && atHome && !homeShip.down && !homeShip.occupant && range(pos,homeShip) < 85) {
        target = homeShip;
        instruction = "Board " + homeShip.label;
        note = (flight.nearestFree() === homeShip ? "E to board" : "Approach the aircraft") +
          (imperial() ? " · Protect the harvester" : " · Or go on foot to West Watch");
      } else if (flight.pilot?.mode === "landed") note = IS_MOBILE ? "Hold Up to launch" : "Hold Space to launch";
    } else if (phase === "defend") {
      instruction = imperial() ? "Protect the harvester" : "Defend West Watch";
      const seconds = Math.max(1, Math.ceil(HarkonnenPatrol.duration - elapsed));
      note = "Hull " + percent(guard) + "% · Hold " + seconds + "s" + (imperial() ? " · " + ambush.warning : " or down both scouts");
    } else {
      target = hostiles().find(t => !t.down);
      if (!target) return;
      heading = imperial() ? "Harkonnen · Fremen outposts " + Number(east.down || west.down) + "/2" : "Fremen · Stop the harvest";
      instruction = imperial() ? "Search the " + (target === east ? "eastern" : "western") + " ridge" : "Destroy the harvester";
      note = target === east ? "Cross the Shield Wall · Look for twin wind traps"
        : target === west ? "Fly low and look for the wind traps" : "Use rockets or lure a worm with a thumper";
      if (found.has(target)) {
        instruction = imperial() ? "Disable " + target.label : target.label;
        note = "Hull " + percent(target) + "% · " + (imperial() ? "Hit the generators outside" : "Strike or draw a worm here");
      }
    }
    const searching = phase === "raid" && imperial() && !found.has(target);
    const aim = searching ? { x: target.x + 105, z: target.z + 76 } : target;
    const dist = range(pos,aim);
    write(title,heading);
    write(route,instruction + " · " + Math.round(dist) + " m");
    write(detail,note);
    camera.getWorldDirection(direction);
    needle.hidden = dist < 6;
    const bearing = Math.atan2(aim.x - pos.x, pos.z - aim.z) - Math.atan2(direction.x, -direction.z);
    needle.style.transform = "rotate(" + bearing + "rad)";
    if (searching || dist < 12 || dist > 1800 || !target.model.group.visible) return;
    direction.copy(target.model.group.position);
    direction.y += target.frame.size * 5 + 4;
    direction.project(camera);
    if (Math.abs(direction.x) > .96 || Math.abs(direction.y) > .94 || Math.abs(direction.z) > 1) return;
    marker.hidden = false;
    marker.classList.toggle("enemy",phase === "raid");
    marker.style.left = (direction.x + 1) * 50 + "%";
    marker.style.top = (1 - direction.y) * 50 + "%";
  }

  function replay() {
    if (ended()) location.reload();
  }
  hud.addEventListener("click",replay);
  document.addEventListener("keydown",event => {
    if (event.code === "KeyR" && !event.repeat && !document.querySelector("dialog[open]")) replay();
  });
  return {start,reset,update,draw,targets,ambush,get homePad() {return imperial() ? raptor.pad : dragonfly.pad;},get phase() {return phase;}};
}
