import * as THREE from "three";
import { raycastWorldCollision } from "../world/collision.js";
import { OPERATION } from "../config.js";
import { updateVehicleShield } from "../vehicles/vehicle-shield.js";
import { concealed } from "../player/sand-cloak.js";
import { bodyCenter } from "../player/player-model.js";
import { exposedPlayer, raiderHit } from "./raider.js";
import { mp, state } from "../state.js";

export function createPatrolView({ camera, player, flight, engine, weapons, ground, team }) {
  const wing = flight.patrol;
  const origin = new THREE.Vector3(), direction = new THREE.Vector3();
  // Keep identity stable so rounds in flight trace against the updated position.
  const defender = Object.assign(new THREE.Vector3(), { id: "mission-defender", infantry: true });
  const local = HarkonnenPatrol.create({
    wing, ground, observers: () => [player.position],
    obstacle: (p, d, length) => raycastWorldCollision(origin.copy(p), direction.copy(d), length)?.distance,
    shoot: shot => weapons.remoteShot(shot),
    damage(craft, amount, shooter) {
      if (craft === defender) return raiderHit("patrol", amount, shooter);
      flight.strike(craft, "patrol", amount);
      if (craft.down && !craft.stationary) state.deathByPatrol = true;
    },
  });
  let packet = null, sincePacket = 0;
  const hud = document.createElement("div");
  hud.id = "patrolHud";
  hud.hidden = true;
  hud.innerHTML = '<strong>Harkonnen patrol</strong><span><i></i><b></b></span>';
  const needle = hud.querySelector("i"), status = hud.querySelector("b");
  document.body.appendChild(hud);
  const markers = wing.map(() => {
    const mark = document.createElement("div");
    mark.className = "patrolMark";
    mark.hidden = true;
    mark.innerHTML = '<div><i></i></div>';
    document.body.appendChild(mark);
    return { mark, bar: mark.querySelector("i") };
  });

  function set(data) {
    const fresh = packet?.serial !== data?.serial;
    packet = data;
    sincePacket = 0;
    wing.forEach((c, i) => {
      const incoming = data?.ships[i];
      if (!incoming) { c.down = true; return; }
      if (incoming.down && !c.down && !fresh) flight.patrolDestroyed(c, incoming.downCause);
      if (fresh || c.down) Object.assign(c, incoming, { kick: null });
      c.shield = incoming.shield;
      c.health = incoming.health;
      c.mode = incoming.mode;
    });
  }

  // Bridge the server's 10 Hz snapshots without snapping through the +-pi seam.
  function follow(c, goal, dt) {
    const t = 1 - Math.exp(-19 * dt);
    c.x += (goal.x + Math.sin(goal.yaw) * goal.speed * sincePacket - c.x) * t;
    c.z += (goal.z + Math.cos(goal.yaw) * goal.speed * sincePacket - c.z) * t;
    c.y += (goal.y - c.y) * t;
    c.bank += (goal.bank - c.bank) * t;
    c.pitch += (goal.pitch - c.pitch) * t;
    const yaw = goal.yaw - c.yaw;
    c.yaw += Math.atan2(Math.sin(yaw), Math.cos(yaw)) * t;
  }

  function update(dt) {
    if (mp.connected) sincePacket = Math.min(0.16, sincePacket + dt);
    else if (state.hasPlayed) {
      const pilots = flight.pilot && (local.objective || team() === "fremen") ? [flight.pilot] : [];
      const onFoot = OPERATION && local.objective && team() === "fremen" && exposedPlayer();
      if (onFoot) {
        bodyCenter(player, defender);
        defender.concealed = concealed(player.userData, Infinity);
      }
      local.step(dt, pilots, !OPERATION, onFoot ? defender : null);
    }
    wing.forEach((c, i) => {
      const g = c.model.group;
      g.visible = !c.down;
      if (c.down) return;
      if (packet) follow(c, packet.ships[i], dt);
      g.position.set(c.x, c.y + c.skidOffset, c.z);
      g.rotation.y = c.yaw;
      updateVehicleShield(c, dt);
      c.model.update(dt, { mode: c.mode, altitude: 30,
        bank: c.bank + (c.kick?.bank ?? 0), pitch: c.pitch + (c.kick?.pitch ?? 0) });
    });
  }

  function draw() {
    const event = mp.connected ? packet : local;
    const phase = event?.phase || "idle";
    if (phase === "scheduled") {
      engine(Infinity, 0);
      for (const { mark } of markers) mark.hidden = true;
      hud.hidden = !state.hasPlayed;
      needle.hidden = true;
      hud.classList.remove("danger");
      hud.classList.add("online");
      status.textContent = "Scouts arriving in " + event.arrivesIn + "s";
      return;
    }
    if (phase === "idle") {
      engine(Infinity, 0);
      if (!hud.hidden) hud.hidden = true;
      for (const { mark } of markers) if (!mark.hidden) mark.hidden = true;
      return;
    }
    const friendly = team() === "harkonnen";
    const pos = player.position;
    let nearest, range = Infinity, count = 0;
    camera.updateMatrixWorld();
    wing.forEach((c, i) => {
      const { mark, bar } = markers[i];
      if (c.down) { mark.hidden = true; return; }
      count++;
      const g = c.model.group.position;
      const d = g.distanceTo(pos);
      if (d < range) { range = d; nearest = c; }
      origin.copy(g).project(camera);
      mark.hidden = friendly || d > 950 || origin.z > 1 || origin.z < -1 || Math.abs(origin.x) > 1 || Math.abs(origin.y) > 1;
      if (mark.hidden) return;
      const x = (origin.x + 1) * innerWidth / 2;
      const y = (1 - origin.y) * innerHeight / 2 - Math.min(85, 8 + innerHeight * 2.5 / Math.max(1, d));
      mark.style.transform = "translate(" + Math.round(x) + "px," + Math.round(y) + "px)";
      mark.classList.toggle("shielded", c.shield.active);
      bar.style.transform = "scaleX(" + (c.shield.active ? c.shield.charge : c.health / c.frame.hp) + ")";
    });
    const right = camera.matrixWorld.elements;
    const side = nearest ? ((nearest.x - pos.x) * right[0] + (nearest.z - pos.z) * right[2]) / Math.max(1, range) : 0;
    engine(state.hasPlayed ? range : Infinity, Math.max(-1, Math.min(1, side)));
    hud.hidden = !state.hasPlayed || (nearest ? range > HarkonnenPatrol.contactRange : phase !== "cleared");
    if (hud.hidden) return;
    needle.hidden = !nearest;
    if (nearest) {
      camera.getWorldDirection(direction);
      const turn = Math.atan2(nearest.x - pos.x, pos.z - nearest.z) - Math.atan2(direction.x, -direction.z);
      needle.style.transform = "rotate(" + turn + "rad)";
    }
    const targeted = event.target && (event.target === flight.pilot?.id || event.target === defender.id || event.target === mp.socket?.id);
    const label = phase === "cleared" ? "Both scouts down" : phase === "leaving" ? "Breaking off"
      : friendly ? "Friendly" : phase === "inbound" ? "Inbound" : targeted ? "Evade or engage"
        : event.target ? "Engaged" : "Searching";
    const shielded = !friendly && wing.some(c => !c.down && c.shield.active);
    const laser = (flight.pilot?.weapon ?? state.equippedWeapon) === "lasgun";
    const risk = shielded ? (laser ? ` · ${ThopterKit.backfirePercent}% backfire` : " · Shields up") : "";
    const hideHint = phase === "inbound" && !friendly && !flight.pilot && state.surfaceType === "sand" && !player.userData.cloakUntil
      ? state.shieldActive ? " · F to lower shield" : " · Stop and hold V" : "";
    const text = nearest ? label + " · " + count + (count === 1 ? " scout" : " scouts") + " · " + Math.round(range) + " m" + (hideHint || risk) : label;
    if (status.textContent !== text) status.textContent = text;
    hud.classList.toggle("danger", Boolean(targeted));
    hud.classList.toggle("online", mp.connected || OPERATION);
  }

  function control(action) {
    if (mp.connected) return;
    if (action === "clear") { local.dismiss(); return; }
    camera.getWorldDirection(direction);
    local.start({ x: player.position.x, y: player.position.y, z: player.position.z,
      yaw: flight.pilot?.yaw ?? Math.atan2(direction.x, direction.z) });
  }

  return { update, draw, control, set, reset() { set(null); local.clear(); },
    withdraw: local.withdraw,
    get phase() { return local.phase; },
    raid(target, yaw) {
      local.clear();
      return local.start({x: target.x, y: target.y + 58, z: target.z, yaw}, target);
    },
  };
}
