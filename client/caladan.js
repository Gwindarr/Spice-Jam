// Suspend the desert scene during the visit. A quick return restores the
// departure point. A Guild passage brings the Lighter into the other hold.
import * as THREE from "three";
import { aircraft } from "./aircraft.js";
import { createCaladanFlight } from "./caladan-flight.js";
import { playFoldspaceChord } from "./space.js";

export function createCaladan({
  renderer,
  camera,
  controls,
  player,
  port,
  sfx,
  mobile,
  clearInput,
  arriveByLighter,
}) {
  const shell = document.createElement("section");
  shell.id = "caladan";
  shell.innerHTML = `
    <div class="sea-heading"><span>✧ &nbsp; WESTERN ARCHIPELAGO</span><h1>Caladan</h1></div>
    <div class="sea-gauges"><span data-place></span><span data-gauge></span><span data-fuel></span><span data-wind></span></div>
    <div class="sea-loss" role="status"></div>
    <div class="sea-waypoint" hidden><i></i><span></span></div>
    <div class="sea-start">
      <div><button type="button" data-start>Launch Raptor</button>
        <button type="button" data-swap hidden></button>
        <button type="button" data-patrol hidden>Pirate pursuit</button></div>
      <span>Fly through the Needle or dive into the ruins below</span>
    </div>
    <div class="sea-hint"></div>
    <div class="sea-keys"></div>
    <div class="sea-touch">
      <div><button data-hold="KeyW">▲</button><button data-hold="KeyS">▼</button></div>
      <div><button data-action="KeyG" hidden>Glide</button><button data-hold="Space">＋</button><button data-hold="KeyC">−</button></div>
      <div><button data-action="KeyE">Dive</button><button data-action="KeyT">Weather</button>
      <button data-action="KeyX">Home</button><button data-action="KeyR">Quick return</button></div>
    </div>
    <div class="sea-fold"><canvas></canvas><span></span></div>`;
  document.body.appendChild(shell);
  const prompt = document.createElement("div");
  prompt.id = "caladanGate";
  prompt.textContent = "E   ·   Guild passage to Caladan";
  prompt.hidden = true;
  document.body.appendChild(prompt);
  const gate = shell.querySelector(".sea-fold");
  const foldCanvas = gate.querySelector("canvas");
  const ctx = foldCanvas.getContext("2d");
  const guidance = shell.querySelector(".sea-hint");
  const keys = shell.querySelector(".sea-keys");
  const place = shell.querySelector("[data-place]");
  const gauge = shell.querySelector("[data-gauge]");
  const fuel = shell.querySelector("[data-fuel]");
  const loss = shell.querySelector(".sea-loss");
  const marker = shell.querySelector(".sea-waypoint");
  const markerLabel = marker.querySelector("span");
  const interact = shell.querySelector('[data-action="KeyE"]');
  const write = (node, text) => {
    if (node.textContent !== text) node.textContent = text;
  };
  const start = shell.querySelector("[data-start]");
  const wind = shell.querySelector("[data-wind]");
  const glide = shell.querySelector('[data-action="KeyG"]');
  const swap = shell.querySelector("[data-swap]");
  const pursuit = shell.querySelector("[data-patrol]");
  const caption = shell.querySelector(".sea-start span");
  const resetButton = shell.querySelector('[data-action="KeyX"]');
  const savedLook = new THREE.Euler();
  const held = new Set();
  let flight,
    active = false,
    outbound = false,
    orbital = false,
    transit = -1,
    entered = false;
  let drag = null;
  const visiting = () => active || transit >= 0;
  const clear = () => {
    held.clear();
    drag = null;
  };
  function changeWorld(arrive, startAtHarbour = false) {
    clear();
    clearInput();
    active = arrive;
    if (arrive) {
      savedLook.copy(camera.rotation);
      flight ??= createCaladanFlight(renderer, mobile, (crashed) => {
        if (crashed) {
          clear();
          sfx.spiceBlow.play({ playbackRate: 1.5 });
        } else sfx.maulaImpact.play({ playbackRate: 1.2 });
      });
      if (orbital) flight.arriveInOrbit(camera);
      else flight.reset(camera, startAtHarbour);
    } else {
      stopPatrol();
      if (orbital) arriveByLighter();
      else camera.rotation.copy(savedLook);
    }
  }
  function passage(toSea, byLighter = false) {
    if (transit >= 0) return;
    outbound = toSea;
    orbital = byLighter;
    transit = 0;
    clearInput();
    prompt.hidden = true;
    document.body.classList.add("caladan-active");
    shell.classList.add("crossing");
    gate.querySelector("span").textContent = outbound ? "ARRAKIS    ✧    CALADAN" : "CALADAN    ✧    ARRAKIS";
    foldCanvas.width = innerWidth;
    foldCanvas.height = innerHeight;
    playFoldspaceChord();
  }
  function fold(t) {
    const { width: w, height: h } = foldCanvas;
    const intensity = Math.sin(Math.PI * t);
    gate.style.opacity = String(Math.min(1, intensity * 1.8));
    ctx.fillStyle = "#03101f";
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(t * 0.25);
    const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(w, h) * 0.48);
    halo.addColorStop(0, "#f6fcff");
    halo.addColorStop(0.045 + intensity * 0.19, t < 0.5 ? "#efa45d" : "#56cedb");
    halo.addColorStop(1, "#0c255300");
    ctx.fillStyle = halo;
    ctx.fillRect(-w, -h, w * 2, h * 2);
    ctx.strokeStyle = "#e5faff";
    for (let i = 0; i < 384; i++) {
      const angle = i * 2.39996;
      const f = (i * 0.737 + 2 * t) % 1,
        r = f * f * h;
      const dr = 2 + r * intensity * 0.75;
      ctx.globalAlpha = f * 0.83;
      ctx.beginPath();
      ctx.moveTo(r * Math.cos(angle), r * Math.sin(angle));
      ctx.lineTo((r + dr) * Math.cos(angle), (r + dr) * Math.sin(angle));
      ctx.stroke();
    }
    ctx.restore();
  }
  function startPatrol() {
    clear();
    flight.startPatrol(camera, shell);
    shell.classList.add("on-patrol");
    pursuit.hidden = true;
    write(start, "Launch pursuit");
    write(caption, "A pirate hit a trade Lighter. Keep the raider in sight within 85 m for 3 seconds.");
    write(resetButton, "Retry");
  }
  function stopPatrol() {
    if (!flight.patrol) return;
    flight.patrol.stop();
    shell.classList.remove("on-patrol");
    write(resetButton, "Home");
    write(caption, "Fly through the Needle or dive into the ruins below");
  }
  function action(code) {
    if (!active || transit >= 0 || !controls.isLocked) return;
    if (code === "KeyR") passage(false);
    if (code === "KeyT") flight.toggleWeather();
    if (code === "KeyG") flight.toggleGlide();
    if (flight.patrol) {
      if (code === "KeyX") startPatrol();
      if (code === "KeyE") {
        clear();
        stopPatrol();
        flight.reset(camera);
      }
      return;
    }
    if (code === "KeyX") flight.reset(camera);
    if (code === "KeyE") {
      if (flight.crashed) flight.reset(camera);
      else if (flight.canFold()) passage(false, true);
      else flight.interact(camera);
    }
  }
  const resume = () => {
    if (active && !controls.isLocked) controls.lock();
  };
  start.onclick = resume;
  swap.onclick = () => {
    if (controls.isLocked || !active) return;
    flight.selectThopter(flight.thopter === "dragonfly" ? "raptor" : "dragonfly");
    if (flight.patrol) startPatrol();
    else flight.reset(camera);
  };
  pursuit.onclick = () => {
    startPatrol();
    resume();
  };
  controls.addEventListener("unlock", clear);
  window.addEventListener("blur", clear);
  for (const type of ["keydown", "keyup"])
    window.addEventListener(
      type,
      (event) => {
        if (!visiting()) return;
        event.stopPropagation();
        if (event.code === "Escape") return;
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        event.preventDefault();
        if (type === "keyup") held.delete(event.code);
        else if (!event.repeat) {
          if (!controls.isLocked && event.code === "Enter") resume();
          if (!controls.isLocked) return;
          held.add(event.code);
          action(event.code);
        }
      },
      true
    );
  shell.addEventListener("pointerdown", (event) => {
    event.stopPropagation();
    if (!controls.isLocked) return;
    const btn = event.target.closest("button");
    if (btn?.dataset.action) action(btn.dataset.action);
    else if (btn?.dataset.hold) held.add(btn.dataset.hold);
    else if (mobile) drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    event.target.setPointerCapture(event.pointerId);
  });
  shell.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId) return;
    camera.rotation.y -= (event.clientX - drag.x) * 0.004;
    camera.rotation.x = THREE.MathUtils.clamp(camera.rotation.x - (event.clientY - drag.y) * 0.004, -1.42, 1.42);
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  shell.addEventListener("lostpointercapture", (event) => {
    if (event.target.dataset.hold) held.delete(event.target.dataset.hold);
    if (drag?.id === event.pointerId) drag = null;
  });
  // While pointer-locked, mouse events target the body rather than the HUD.
  window.addEventListener(
    "pointerdown",
    (event) => {
      if (visiting() && !shell.contains(event.target)) event.stopPropagation();
    },
    true
  );
  function update(dt) {
    if (!visiting()) return false;
    if (transit >= 0) {
      const before = transit;
      transit += dt;
      const duration = 2.8;
      if (before < duration / 2 && transit >= duration / 2) changeWorld(outbound);
      fold(Math.min(1, transit / duration));
      if (transit >= duration) {
        transit = -1;
        shell.classList.remove("crossing");
        document.body.classList.toggle("caladan-active", active);
      }
    }
    if (!active) return transit >= 0 && outbound;
    const running = controls.isLocked && transit < 0;
    shell.classList.toggle("running", running);
    if (running) entered = true;
    const key = (code) => Number(held.has(code));
    const input = running
      ? {
          forward: key("KeyW") - key("KeyS"),
          side: key("KeyD") - key("KeyA"),
          vertical: key("Space") - Math.max(key("KeyC"), key("ControlLeft")),
          fast:
            held.has("ShiftLeft") || held.has("ShiftRight") || (mobile && held.has("KeyW") && flight.patrol?.boost),
        }
      : null;
    flight.draw(dt, camera, input);
    if (!running) {
      swap.hidden = flight.mode !== "flight";
      pursuit.hidden = !!flight.patrol || flight.place !== "Caladan Spaceport";
      if (!swap.hidden) {
        const spec = aircraft[flight.thopter];
        const dragonfly = flight.thopter === "dragonfly";
        write(start, entered ? "Resume" : flight.patrol ? "Launch pursuit" : "Launch " + spec.name);
        write(swap, "Switch to " + (dragonfly ? "Raptor" : "Dragonfly"));
        if (!flight.patrol) {
          const role = dragonfly ? "Stable hover · Tight turns · Light hull" : "Glide to save fuel · Strong hull";
          write(
            caption,
            spec.name + " · " + spec.boost + " m/s boost · " + role + (entered ? " · Switching restarts flight" : "")
          );
        }
      } else if (entered) write(start, "Resume");
    }
    const y = flight.height;
    if (gauge.dataset.damage !== String(flight.damage)) gauge.dataset.damage = flight.damage;
    const label = flight.patrol ? "Free flight" : flight.action;
    const help = flight.patrol ? "" : flight.hint;
    write(guidance, help === label ? (mobile ? "" : "E   ·   " + help) : help);
    const mode =
      flight.mode === "lighter"
        ? "GUILD LIGHTER"
        : flight.mode === "flight"
          ? flight.name.toUpperCase()
          : y < 0
            ? "DIVING"
            : flight.mode === "swim"
              ? "SWIMMING"
              : "ON FOOT";
    write(place, flight.place);
    write(
      gauge,
      mode +
        "   /   " +
        Math.round(flight.speed) +
        " m/s   /   " +
        Math.round(Math.abs(y)) +
        " m " +
        (y < 0 ? "deep" : "alt") +
        (flight.hull < 100 ? "   /   HULL " + flight.hull + "%" : "")
    );
    write(interact, label);
    write(loss, flight.loss);
    const point = running && flight.waypoint;
    marker.hidden = !point;
    if (point) {
      marker.style.left = point.x + "%";
      marker.style.top = point.y + "%";
      marker.classList.toggle("edge", point.edge);
      marker.style.setProperty("--angle", point.angle + "rad");
      write(markerLabel, point.label);
    }
    const tank = flight.fuel;
    const power = flight.gliding
      ? "Engines off"
      : tank === 0
        ? "Reserve power"
        : input?.fast && (input.forward || input.side)
          ? "Boost"
          : "";
    const refuel = tank <= 15 ? " · Refuel at spaceport" : "";
    write(fuel, tank === null ? "" : "FUEL " + tank + "%" + (power ? " · " + power : "") + refuel);
    fuel.classList.toggle("alert", tank !== null && tank <= 15);
    glide.hidden = !flight.canGlide;
    write(glide, flight.gliding ? "Power" : "Glide");
    let windText = "";
    if ((flight.storm || flight.canGlide) && flight.mode === "flight" && !flight.crashed && !flight.patrol?.result) {
      if (flight.gliding)
        windText = (flight.storm ? "Storm glide" : "Gliding") + " · " + (mobile ? "Tap Power" : "G to power up");
      else {
        const advice = flight.canGlide
          ? mobile
            ? "Tap Glide"
            : "G to glide"
          : flight.speed < 1
            ? "Hover locked"
            : "Slow to hover";
        windText =
          (flight.storm
            ? (flight.strain === 100 ? "Hull damage · " : "") + "Wing strain " + flight.strain + "% · "
            : "") + advice;
      }
    }
    write(wind, windText);
    wind.classList.toggle("alert", flight.strain > 65 && !flight.gliding);

    if (flight.patrol) {
      const moveHelp = flight.patrol.result
        ? ""
        : "WASD  Move     ·     Shift  Boost     ·     Space / C  Up / down     ·     ";
      write(keys, moveHelp + "X  Retry     ·     E  Free flight     ·     R  Arrakis");
      return true;
    }
    const hint = "E  " + label;
    write(
      keys,
      (flight.mode === "walk"
        ? "WASD  Walk     ·     Shift  Run     ·     Space  Jump     ·     "
        : "WASD  Move     ·     Shift  Boost     ·     Space / C  Up / down     ·     ") +
        hint +
        "     ·     T  " +
        (flight.storm ? "Clear skies" : "Storm") +
        "     ·     X  Reset     ·     R  Quick return"
    );
    return true;
  }
  function checkPort(interact, canBoard) {
    const p = player.position;
    const near = canBoard && controls.isLocked && Math.hypot(p.x - port.x, p.y - port.y, p.z - port.z) < 26;
    if (prompt.hidden === near) prompt.hidden = !near;
    if (near && interact) passage(true);
  }
  function preview(params) {
    const startAtHarbour = params.has("harbour");
    if (startAtHarbour) {
      write(start, "Explore spaceport");
      write(caption, "Walk to the keep, board the Guild Lighter or chase a raider in the Raptor.");
    }
    document.body.classList.add("caladan-active");
    changeWorld(true, startAtHarbour);
    if (params.has("dragonfly")) {
      flight.selectThopter("dragonfly");
      flight.reset(camera, startAtHarbour);
    }
    if (params.has("storm") && !flight.storm) flight.toggleWeather();
    if (params.has("patrol")) startPatrol();
  }
  return { update, checkPort, preview, depart: () => passage(true, true) };
}
