import * as THREE from "three";
import { createBoat } from "../world/caladan/caladan-boats.js";
import { createConvoyRun, pulseRange, safeWater } from "./caladan-convoy-run.js";
import { clearPath } from "./caladan-patrol.js";
import { escapeRoute } from "../world/caladan/caladan-routes.js";
import { slowAlongside } from "../world/caladan/caladan-trade.js";
import { createBlast } from "../vehicles/flight-impact.js";
import { waveHeight } from "../world/caladan/caladan-sea.js";

function write(node, value) {
  if (node.textContent !== value) node.textContent = value;
}

function buildGate(parent, route) {
  const u = safeWater / route.getLength();
  const centre = route.getPointAt(u),
    direction = route.getTangentAt(u);
  const steel = new THREE.MeshStandardMaterial({ color: 0x405367 });
  const amber = new THREE.MeshBasicMaterial({ color: 0xffaa4c, toneMapped: false });
  const buoys = [-1, 1].map((side) => {
    const hull = new THREE.Mesh(new THREE.CylinderGeometry(3, 5, 5, 10), steel);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.6, 8, 8), steel);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 3, 10), amber);
    mast.position.y = 6;
    lamp.position.y = 11;
    hull.add(mast, lamp);
    parent.add(hull);
    hull.position.set(centre.x - direction.z * side * 50, 0, centre.z + direction.x * side * 50);
    return hull;
  });
  return (time, weather) => {
    for (const buoy of buoys) {
      const p = buoy.position;
      p.y = waveHeight(p.x, p.z, time, weather);
      buoy.rotation.z = 0.07 * Math.sin(time * 2 + p.x);
    }
  };
}

function createTorpedo() {
  const model = new THREE.Group();
  const nose = new THREE.Mesh(
    new THREE.SphereGeometry(1.25, 10, 6),
    new THREE.MeshBasicMaterial({ color: 0xff4e21, toneMapped: false })
  );
  const wake = new THREE.Mesh(
    new THREE.ConeGeometry(2.4, 22, 8),
    new THREE.MeshBasicMaterial({ color: 0xdfffff, transparent: true, opacity: 0.72, depthWrite: false })
  );
  wake.rotation.x = Math.PI / 2;
  wake.scale.z = 0.26;
  wake.position.set(0, -0.9, -11);
  model.add(nose, wake);
  return model;
}

// Keep the freighters, raiders, their wakes and their effects pooled between runs.
export function createConvoy(scene, islands, shell, sfx, marker, mobile) {
  const route = escapeRoute("corsair");
  const group = new THREE.Group();
  scene.add(group);
  const gate = buildGate(group, route);
  const hud = document.createElement("div");
  hud.className = "patrol convoy";
  hud.innerHTML = `
    <div class="patrol-status">
      <div class="patrol-line"><b>Convoy escort</b><time></time></div>
      <div class="convoy-ships"><span></span><span></span></div>
      <div class="convoy-log" role="status"></div>
      <button data-action="KeyV"></button>
    </div>`;
  shell.appendChild(hud);
  const title = hud.querySelector("b"),
    clock = hud.querySelector("time");
  const log = hud.querySelector(".convoy-log"),
    pulse = hud.querySelector("button");
  const hulls = hud.querySelectorAll(".convoy-ships span");
  function addBoat(kind) {
    const boat = createBoat(kind);
    boat.setCargo(kind === "freighter");
    group.add(boat.group);
    const tag = document.createElement("div");
    tag.className = "patrol-target";
    tag.innerHTML = "<i></i><span></span>";
    hud.appendChild(tag);
    const torpedo = kind === "skiff" && createTorpedo();
    if (torpedo) group.add(torpedo);
    return { boat, tag, label: tag.querySelector("span"), torpedo };
  }
  const traders = Array.from({ length: 2 }, () => addBoat("freighter"));
  const pirates = Array.from({ length: 4 }, () => addBoat("skiff"));
  const blasts = [createBlast(group), createBlast(group)];
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.96, 1, 80),
    new THREE.MeshBasicMaterial({ color: 0x97ffec, transparent: true, depthWrite: false, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  group.add(ring);
  const pilot = new THREE.Vector3(),
    scratch = new THREE.Vector3(),
    predicted = new THREE.Vector3();
  let run,
    message,
    messageTime,
    blastIndex = 0,
    pulseAge;

  function effect(event, body) {
    if (event === "pulse") {
      pulseAge = 0;
      ring.position.set(body.position.x, 1, body.position.z);
      sfx.thumperPulse.play();
      return;
    }
    if (event === "launch") {
      sfx.rocket.play();
      return;
    }
    blasts[blastIndex++ % blasts.length].at(body.position);
    sfx.rocketBurst.play({ volumeMultiplier: Math.min(1, 120 / (30 + pilot.distanceTo(body.position))) });
    message =
      event === "kill"
        ? "Skiff destroyed"
        : event === "intercept"
          ? "Torpedo stopped"
          : body.name + (event === "lost" ? " sunk" : " hit!");
    messageTime = 1.6;
  }

  function start(position) {
    run = createConvoyRun(route, effect);
    const tangent = route.getTangentAt(0);
    const altitude = position.y;
    route.getPointAt(0, position);
    position.y = altitude;
    pilot.copy(position);
    group.visible = true;
    hud.hidden = false;
    hud.classList.remove("finished", "won");
    title.textContent = "Convoy escort";
    messageTime = 0;
    pulseAge = Infinity;
    ring.visible = false;
    for (const blast of blasts) blast.clear();
    for (const { boat, tag } of [...traders, ...pirates]) {
      boat.resetRide();
      tag.hidden = true;
    }
    return Math.atan2(-tangent.x, -tangent.z);
  }

  function mark(model, point, camera, style, text) {
    const { tag, label } = model;
    if (run.result) return;
    const m = marker(camera, pilot, point, text);
    tag.hidden = false;
    tag.className = "patrol-target " + style + (m.edge ? " edge" : "");
    tag.style.left = m.x + "%";
    tag.style.top = m.y + "%";
    tag.style.setProperty("--angle", m.angle + "rad");
    write(label, m.edge || pilot.distanceTo(point) > 290 ? m.label : text);
  }

  function update(dt, p, velocity, camera, crashed, time, weather) {
    pilot.copy(p);
    messageTime -= dt;
    run.update(dt, crashed, time, weather);
    gate(time, weather);
    camera.updateMatrixWorld();
    const step = run.result ? 0 : dt;
    for (const blast of blasts) blast.update(dt);
    pulseAge += dt;
    ring.visible = pulseAge < 0.55;
    if (ring.visible) {
      ring.scale.setScalar(Math.min(1, pulseAge * 3.2) * pulseRange);
      ring.material.opacity = 1 - pulseAge / 0.55;
    }
    run.ships.forEach((ship, i) => {
      const model = traders[i];
      model.boat.group.visible = ship.sunk < 3;
      model.tag.hidden = !ship.hp || !!run.result;
      if (model.boat.group.visible) {
        model.boat.update(step, time, weather, ship.position, ship.yaw, ship.hp ? ship.speed : 0, 1 - ship.hp / 3);
        model.boat.body.position.y -= ship.sunk ** 2 * 3;
        model.boat.body.rotation.z += ship.sunk * 0.4;
      }
      if (!model.tag.hidden) {
        scratch.copy(ship.position);
        scratch.y += 16;
        mark(model, scratch, camera, "friendly", ship.name);
      }
      const status = ship.name + "  " + (ship.hp ? "▰".repeat(ship.hp) + "▱".repeat(3 - ship.hp) : "Lost");
      write(hulls[i], status);
      hulls[i].classList.toggle("critical", ship.hp < 2);
    });
    let incoming,
      count = 0;
    run.skiffs.forEach((skiff, i) => {
      const model = pirates[i],
        torpedo = skiff.torpedo;
      model.boat.group.visible = skiff.hp > 0;
      model.torpedo.visible = torpedo.hp > 0;
      model.tag.hidden = true;
      if (skiff.hp) {
        model.boat.update(step, time, weather, skiff.position, skiff.yaw, skiff.speed, 1 - skiff.hp / 5);
        if (!skiff.fired && skiff.target.hp) {
          mark(model, skiff.position, camera, "hostile", skiff.hp < 5 ? "Skiff · " + skiff.hp : "Skiff");
        }
      }
      if (!torpedo.hp) return;
      model.torpedo.position.copy(torpedo.position);
      model.torpedo.rotation.y = torpedo.yaw;
      mark(model, torpedo.position, camera, "incoming", torpedo.eta.toFixed(1) + "s");
      if (run.inRange(torpedo, pilot)) count++;
      if (!incoming || torpedo.eta < incoming.torpedo.eta) incoming = skiff;
    });
    pulse.hidden = !!run.result;
    if (run.result) {
      if (hud.classList.contains("finished")) return;
      log.classList.remove("warning");
      const won = run.result !== "Escort lost" && run.survivors > 0;
      hud.classList.add("finished");
      hud.classList.toggle("won", won);
      title.textContent = run.result;
      clock.textContent = won ? run.survivors + " / 2" : "";
      log.textContent = "Skiffs destroyed " + run.kills + " · Torpedoes stopped " + run.intercepts;
      return;
    }
    write(clock, Math.ceil(run.remaining) + " m");
    const ready = !run.cooldown && count > 0;
    pulse.classList.toggle("ready", ready);
    const status = run.cooldown ? Math.ceil(run.cooldown) + "s" : ready ? "now ×" + count : pulseRange + " m";
    write(pulse, (mobile ? "" : "V  ·  ") + "Pulse  " + status);
    log.classList.toggle("warning", !!incoming);
    write(
      log,
      incoming
        ? "Torpedo → " + incoming.target.name + " · " + incoming.torpedo.eta.toFixed(1) + "s"
        : messageTime > 0
          ? message
          : pilot.distanceTo(run.lead.position) > 245
            ? "Catch the convoy · Boost"
            : run.remaining < 300
              ? "Get through the amber buoys"
              : "Shoot skiffs before they fire"
    );
  }

  return {
    start,
    update,
    kind: "convoy",
    get active() {
      return group.visible;
    },
    get result() {
      return run.result;
    },
    get boost() {
      return pilot.distanceTo(run.lead.position) > 210;
    },
    get cruise() {
      return run.lead.speed;
    },
    hint(afloat) {
      if (!run.cooldown && run.skiffs.some((s) => run.inRange(s.torpedo, pilot))) {
        return mobile ? "Tap Pulse to stop the torpedo" : "V   ·   Pulse now";
      }
      if (run.time >= 4) return "";
      if (afloat) return mobile ? "Slide ▲ to steer · Drag Guns to aim" : "Hold W to match speed · A/D to steer";
      return mobile ? "Push past the ring to boost · Pull back to brake" : "Hold right mouse to aim without turning";
    },
    stop() {
      group.visible = false;
      hud.hidden = true;
    },
    pulse() {
      run.pulse(pilot);
    },
    strike(point) {
      return run.strike(point);
    },
    limitApproach(p, v) {
      for (const ship of run.ships) if (ship.hp) slowAlongside(p, v, ship.position, 35);
      for (const boat of run.skiffs) if (boat.hp) slowAlongside(p, v, boat.position, 19);
    },
    // Show one lead diamond, following the threat closest to the player's sight.
    intercept(out, muzzle, speed, camera) {
      if (run.result) return false;
      let best = Infinity;
      for (const skiff of run.skiffs) {
        const target = skiff.fired ? skiff.torpedo : skiff;
        if (!target.hp || target.position.distanceTo(muzzle) > 340) continue;
        predicted.copy(target.position);
        for (let i = 0; i < 3; i++) {
          const seconds = muzzle.distanceTo(predicted) / speed;
          run.predict(skiff, seconds, predicted);
        }
        scratch.copy(predicted).project(camera);
        const d = scratch.x ** 2 + scratch.y ** 2;
        if (d >= best || scratch.z > 1 || scratch.z < 0 || !clearPath(muzzle, predicted, islands, scratch)) continue;
        out.copy(predicted);
        best = d;
      }
      return best < Infinity;
    },
  };
}
