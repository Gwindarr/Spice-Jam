// Suspend the desert scene during the visit. A quick return restores the
// departure point. A Guild passage brings the Lighter into the other hold.
import * as THREE from "three";
import { aircraft } from "./aircraft.js";
import { flightInput } from "./flight-motion.js";
import { createMoveStick, touchLook } from "./mobile-controls.js";
import { createCaladanFlight } from "./caladan-flight.js";
import { playFoldspaceChord } from "./space.js";
import { raids } from "./caladan-patrol.js";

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
    <div class="sea-sight" hidden><i></i></div>
    <div class="sea-lead" hidden></div>
    <div class="sea-course" hidden><i></i></div>
    <div class="sea-start">
      <div><button type="button" data-start>Launch Raptor</button>
        <button type="button" data-swap hidden></button>
        <button type="button" data-boat hidden>Patrol boat</button>
        <button type="button" data-west hidden>Launch at West Sound</button>
        <button type="button" data-cove hidden>Start at Smugglers' Cove</button>
        <button type="button" data-raid hidden></button>
        <button type="button" data-deploy hidden></button>
        <button type="button" data-patrol hidden>Pirate pursuit</button>
        <button type="button" data-convoy hidden>Convoy escort</button></div>
      <span>Fly through the Needle or dive into the ruins below</span>
      <span data-trade hidden></span>
    </div>
    <div class="sea-hint"></div>
    <div class="sea-keys"></div>
    <div class="sea-touch">
      <div><button data-hold="KeyW">▲</button><button data-hold="KeyS">▼</button></div>
      <div><button data-action="KeyB" hidden>Boat</button><button data-hold="KeyF" hidden>Guns</button>
        <button data-hold="ShiftLeft" hidden>Boost</button><button data-action="KeyG" hidden>Glide</button>
        <button data-hold="Space">＋</button><button data-hold="KeyC">−</button></div>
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
  const convoy = shell.querySelector("[data-convoy]");
  const boatButton = shell.querySelector("[data-boat]");
  const west = shell.querySelector("[data-west]");
  const coveButton = shell.querySelector("[data-cove]");
  const chooseRaid = shell.querySelector("[data-raid]");
  const deploy = shell.querySelector("[data-deploy]");
  const trade = shell.querySelector("[data-trade]");
  const sight = shell.querySelector(".sea-sight");
  const lead = shell.querySelector(".sea-lead");
  const course = shell.querySelector(".sea-course");
  const fire = shell.querySelector('[data-hold="KeyF"]');
  const boarding = shell.querySelector('[data-action="KeyB"]');
  const boost = shell.querySelector('[data-hold="ShiftLeft"]');
  const vertical = shell.querySelectorAll('[data-hold="Space"],[data-hold="KeyC"]');
  const choices = Object.keys(raids);
  let raid = "skiff";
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
  let throttle = null;
  let flightLook = null;
  const stickAxes = { moveX: 0, moveY: 0, boost: false };
  const stick = mobile && createMoveStick(controls, () => flight?.mode === "flight", (moveX, moveY, boost = false) => {
    Object.assign(stickAxes, { moveX, moveY, boost });
  });
  if (stick) shell.append(stick.stickWrap);
  const visiting = () => active || transit >= 0;
  function releaseLook() {
    if (flightLook && flight.mode === "flight") camera.rotation.copy(flightLook);
    flightLook = null;
    held.delete("Look");
  }
  const clear = () => {
    releaseLook();
    if (stick) stick.releaseJoystick();
    held.clear();
    drag = null;
    throttle = null;
  };
  function changeWorld(arrive, startAtHarbour = false) {
    clear();
    clearInput();
    active = arrive;
    if (arrive) {
      savedLook.copy(camera.rotation);
      flight ??= createCaladanFlight(
        renderer,
        mobile,
        (crashed) => {
          if (crashed) {
            clear();
            sfx.spiceBlow.play({ playbackRate: 1.5 });
          } else sfx.maulaImpact.play({ playbackRate: 1.2 });
        },
        sfx
      );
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
  function startPatrol(afloat = flight.mode === "boat", escort = flight.patrol?.kind === "convoy") {
    clear();
    flight.startPatrol(camera, shell, escort ? "convoy" : raid, afloat);
    shell.classList.add("on-patrol");
    convoy.hidden = pursuit.hidden = true;
    write(resetButton, "Retry");
    if (escort) {
      write(start, "Launch escort");
      write(
        caption,
        "Get Tern and Gull through North Sound. Shoot skiffs or " +
          (mobile ? "tap Pulse" : "press V") + " to stop nearby torpedoes."
      );
      return;
    }
    write(start, "Launch pursuit");
    write(
      caption,
      "Recover the " +
        raids[raid].cargo +
        (flight.routeOpen(raid)
          ? " to defend " + raids[raid].region + ". "
          : " to unlock a launch point and supplies in " + raids[raid].region + ". ") +
        (afloat
          ? mobile
            ? "Slide ▲ to steer. Drag Guns to aim at the diamond."
            : "A/D steer. Aim at the diamond and fire in bursts."
          : mobile
            ? "Drag to steer. Push the stick past the ring to boost."
            : "Mouse steers. A/D strafe. Hold right mouse to aim independently.")
    );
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
    if (code === "KeyB" && flight.canBoardBoat) flight.boardBoat(camera);
    if (flight.patrol) {
      if (code === "KeyV") flight.patrol.pulse?.();
      if (code === "KeyX") startPatrol();
      if (code === "KeyE") {
        clear();
        if (flight.recoverCargo()) return;
        stopPatrol();
      }
      return;
    }
    if (code === "KeyE" || code === "KeyX") releaseLook();
    if (code === "KeyX" || (code === "KeyE" && flight.crashed)) {
      flight.restart(camera);
      return;
    }
    if (code === "KeyE") {
      if (flight.canFold()) passage(false, true);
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
    if (flight.patrol) startPatrol(false);
    else flight.reset(camera);
  };
  boatButton.onclick = () => {
    const afloat = flight.mode !== "boat";
    if (flight.patrol) startPatrol(afloat);
    else {
      flight.reset(camera);
      if (afloat) flight.boardBoat(camera);
    }
  };
  chooseRaid.onclick = () => {
    raid = choices[(choices.indexOf(raid) + 1) % choices.length];
    if (flight.patrol) startPatrol();
  };
  pursuit.onclick = () => {
    startPatrol();
    resume();
  };
  convoy.onclick = () => {
    startPatrol(flight.mode === "boat", true);
    resume();
  };
  deploy.onclick = () => {
    flight.launchRoute(camera, raid);
    resume();
  };
  coveButton.onclick = () => {
    flight.launchCove(camera);
    resume();
  };
  west.onclick = () => {
    flight.launchWest(camera);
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
        if (event.metaKey || event.altKey) return;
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
    else if (btn?.dataset.hold) {
      held.add(btn.dataset.hold);
      if (mobile && (flight.mode === "boat" || flight.mode === "flight")) {
        if (flight.mode === "boat" && ["KeyW", "KeyS"].includes(btn.dataset.hold))
          throttle = { id: event.pointerId, x: event.clientX, side: 0 };
        if (btn.dataset.hold === "KeyF") drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      }
    } else if (mobile) drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    event.target.setPointerCapture(event.pointerId);
  });
  shell.addEventListener("pointermove", (event) => {
    if (throttle?.id === event.pointerId) {
      const travel = event.clientX - throttle.x;
      throttle.side = Math.sign(travel) * THREE.MathUtils.clamp((Math.abs(travel) - 5) / 33, 0, 1);
      return;
    }
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (flight.mode === "flight") {
      const look = { lookYaw: camera.rotation.y, lookPitch: camera.rotation.x };
      touchLook(look, dx, dy);
      camera.rotation.set(look.lookPitch, look.lookYaw, 0, "YXZ");
    } else {
      camera.rotation.y -= dx * 0.004;
      camera.rotation.x = THREE.MathUtils.clamp(camera.rotation.x - dy * 0.004, -1.42, 1.42);
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  shell.addEventListener("lostpointercapture", (event) => {
    if (event.target.dataset.hold) held.delete(event.target.dataset.hold);
    if (drag?.id === event.pointerId) drag = null;
    if (throttle?.id === event.pointerId) throttle = null;
  });
  // While pointer-locked, mouse events target the body rather than the HUD.
  window.addEventListener(
    "pointerdown",
    (event) => {
      if (visiting() && !shell.contains(event.target)) event.stopPropagation();
    },
    true
  );
  // Mouse events report each button even when firing during free look.
  window.addEventListener(
    "mousedown",
    (event) => {
      if (mobile || !active || !controls.isLocked || transit >= 0 || shell.contains(event.target)) return;
      if (event.button === 0) held.add("MouseFire");
      if (event.button === 2) {
        held.add("Look");
        if (flight.mode === "flight" && !flightLook) flightLook = camera.rotation.clone();
      }
    },
    true
  );
  window.addEventListener(
    "mouseup",
    (e) => {
      if (e.button === 0) held.delete("MouseFire");
      if (e.button === 2) releaseLook();
    },
    true
  );
  window.addEventListener(
    "pointercancel",
    () => {
      held.delete("MouseFire");
      releaseLook();
    },
    true
  );
  window.addEventListener("contextmenu", (event) => {
    if (active && controls.isLocked) event.preventDefault();
  });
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
    const thopter = flight.mode === "flight";
    const input = running
      ? {
          ...flightInput(key, true, thopter ? stickAxes : null),
          fire: held.has("MouseFire") || held.has("KeyF"),
          rudder: throttle?.side,
          flightLook,
          look: !!drag || held.has("Look"),
          center: held.has("KeyQ"),
        }
      : null;
    flight.draw(dt, camera, input);
    if (stick) {
      const piloting = running && flight.mode === "flight";
      if (!piloting && !stick.stickWrap.hidden) stick.releaseJoystick();
      stick.stickWrap.hidden = !piloting;
      shell.classList.toggle("sea-pilot", piloting);
      write(stick.stickTag, input?.jet ? "Boost" : "Fly");
    }
    const afloat = flight.mode === "boat";
    const escort = flight.patrol?.kind === "convoy";
    if (!running) {
      const inHangar =
        afloat || flight.mode === "flight" || (flight.place === "Caladan Spaceport" && flight.mode === "walk");
      swap.hidden = flight.mode !== "flight" && !afloat;
      boatButton.hidden = !inHangar;
      chooseRaid.hidden = !inHangar || escort;
      west.hidden = !afloat || !!flight.patrol || flight.westStart;
      coveButton.hidden = !inHangar || !!flight.patrol;
      write(boatButton, afloat ? "Switch to " + flight.name : "Patrol boat");
      write(chooseRaid, "Target · " + raids[raid].name + " ›");
      deploy.hidden = !inHangar || !!flight.patrol || !flight.routeOpen(raid);
      if (!deploy.hidden) write(deploy, "Launch at " + raids[raid].region);
      convoy.hidden = pursuit.hidden = !!flight.patrol || !inHangar;
      if (!swap.hidden) {
        const spec = aircraft[flight.thopter];
        const dragonfly = flight.thopter === "dragonfly";
        const launch = flight.patrol ? (escort ? "escort" : "pursuit") : (afloat ? "patrol boat" : spec.name);
        write(start, entered ? "Resume" : "Launch " + launch);
        write(swap, "Switch to " + (dragonfly ? "Raptor" : "Dragonfly"));
        if (afloat && flight.westStart)
          write(
            caption,
            mobile
              ? "Slide ▲ to steer · Boost over the swells"
              : "W to accelerate · A/D to steer · Hold Shift to jump the swells"
          );
        else if (afloat && !flight.patrol)
          write(
            caption,
            mobile ? "Slide ▲ sideways to steer · Drag Guns to aim" : "A/D steer · Mouse aims · Q centres the camera"
          );
        else if (!flight.patrol) {
          const role = dragonfly ? "Stable hover · Tight turns · Light hull" : "Glide to save fuel · Strong hull";
          write(
            caption,
            spec.name + " · " + flight.boostSpeed + " m/s boost · " + role + (entered ? " · Switching restarts flight" : "")
          );
        }
      } else if (entered) write(start, "Resume");
      trade.hidden = !inHangar || !!flight.patrol;
      if (!trade.hidden) {
        const route = raids[raid];
        const status = flight.routeOpen(raid)
          ? "Supply ship available"
          : "Recover " + route.cargo + " to launch, repair and refuel here";
        write(trade, `${route.region} · ${status} · ${flight.openRoutes}/${choices.length} routes open`);
      }
    }
    const y = flight.height;
    if (gauge.dataset.damage !== String(flight.damage)) gauge.dataset.damage = flight.damage;
    const label = flight.patrol
      ? flight.patrol.canRecover
        ? "Recover cargo"
        : flight.patrol.result
          ? "Free roam"
          : escort
            ? "Leave escort"
            : "Leave pursuit"
      : flight.action;
    const aim = running && flight.sight;
    let help = "";
    if (!flight.patrol) help = flight.hint;
    else if (flight.patrol.canRecover) help = label;
    else if (!flight.patrol.result) {
      const showAim = (escort || flight.patrol.needsAimHelp) && aim?.lead && !aim.limited;
      help = flight.patrol.hint?.(afloat) || (showAim ? "Aim at the diamond" : "");
    }
    write(guidance, help === label ? (mobile ? "" : "E   ·   " + help) : help);
    const mode = afloat
      ? "PATROL BOAT"
      : flight.mode === "lighter"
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
        " m/s" +
        (afloat ? "" : "   /   " + Math.round(Math.abs(y)) + " m " + (y < 0 ? "deep" : "alt")) +
        (flight.hull < 100 ? "   /   HULL " + flight.hull + "%" : "")
    );
    write(interact, label);
    course.hidden = !running || (!afloat && !flightLook) || flight.crashed;
    if (!course.hidden) course.style.setProperty("--bearing", camera.rotation.y - flight.heading + "rad");
    lead.hidden = !aim?.lead;
    if (!lead.hidden) {
      lead.style.left = aim.leadX + "%";
      lead.style.top = aim.leadY + "%";
    }
    sight.hidden = fire.hidden = !aim;
    boarding.hidden = !flight.canBoardBoat;
    boost.hidden = !afloat;
    for (const btn of vertical) btn.hidden = afloat;
    if (aim) {
      sight.style.setProperty("--heat", aim.heat * 360 + "deg");
      sight.classList.toggle("jammed", aim.jammed);
      sight.classList.toggle("tracking", aim.tracking);
      sight.classList.toggle("hit", aim.hit);
      sight.classList.toggle("limited", aim.limited);
    }
    write(loss, flight.loss);
    const point = running && flight.waypoint;
    marker.hidden = !point;
    if (point) {
      marker.style.left = "clamp(92px, " + point.x + "%, 100% - 92px)";
      marker.style.top = point.y + "%";
      marker.classList.toggle("edge", point.edge);
      marker.style.setProperty("--angle", point.angle + "rad");
      write(markerLabel, point.label);
    }
    const tank = flight.fuel;
    const power = flight.gliding
      ? "Engines off"
      : tank === 0
        ? "Tank empty"
        : input?.jet && !input.brake
          ? "Boost"
          : "";
    const refuel =
      tank <= 15 ? (flight.openRoutes ? " · Refuel at port or supply ship" : " · Refuel at spaceport") : "";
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

    const moveHelp =
      (afloat
        ? "W/S  Throttle    ·    A/D  Turn    ·    Q  Centre"
        : flight.mode === "flight"
          ? "Mouse  Steer  ·  W  Fly  ·  S  Brake  ·  A/D  Strafe  ·  Space/C  Height  ·  Hold RMB  Aim"
          : "WASD  Move    ·    Space / C  Up / down") +
      "    ·    Shift  Boost    ·    " +
      (aim ? "Click / F  Guns    ·    " : "");
    if (flight.patrol) {
      write(
        keys,
        (flight.patrol.result ? "" : moveHelp) + "X  Retry     ·     E  " + label + "     ·     R  Quick return"
      );
      return true;
    }
    const hint = "E  " + label;
    write(
      keys,
      (flight.mode === "walk" ? "WASD  Walk     ·     Shift  Run     ·     Space  Jump     ·     " : moveHelp) +
        (flight.canBoardBoat ? "B  Patrol boat    ·    " : "") +
        hint +
        "     ·     T  " +
        (flight.storm ? "Light rain" : "Storm") +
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
    if (params.has("hideout")) {
      flight.launchCove(camera);
      write(start, "Enter the hideout");
      write(caption, "Smugglers' Cove · Take the boat out through the gap or call your thopter.");
    } else if (params.has("coast")) flight.launchWest(camera);
    else if (params.has("boat")) {
      flight.reset(camera);
      flight.boardBoat(camera);
    }
    if (params.has("convoy")) startPatrol(flight.mode === "boat", true);
    else if (params.has("patrol")) {
      const target = params.get("patrol");
      raid = Object.hasOwn(raids, target) ? target : "skiff";
      startPatrol();
    }
  }
  return { update, checkPort, preview, depart: () => passage(true, true) };
}
