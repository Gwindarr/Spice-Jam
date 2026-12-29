import { guildPort } from "./arrakeen.js";
import { drawRelief } from "./atlas-map.js";

const { Atlas } = GameWorld;
const half = Atlas.SIZE / 2;
const percent = v => (50 + 100 * v / Atlas.SIZE) + "%";

// The pass meanders with the seed. Place the survey pin on an exposed
// ledge with stable footing, a clear camera boom and a view into the gap.
function wallOverlook(terrain) {
  const yaw = -Math.PI / 2;
  const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
  const surface = {};
  let best = -Infinity, x = -432, z = -3022;
  for (let j = -3080; j <= -2710; j += 4) {
    for (let i = -476; i <= -304; i += 4) {
      const y = GameWorld.duneHeight(terrain, i, j, surface);
      if (surface.wall < 0.52 || y < 155 || y > 285) continue;
      const rise = (forward, side = 0) => GameWorld.duneHeight(terrain,
        i + dx * forward - dz * side, j + dz * forward + dx * side) - y;
      const footing = Math.max(Math.abs(rise(2)), Math.abs(rise(-2)), Math.abs(rise(0, 2)), Math.abs(rise(0, -2)));
      const obstruction = Math.max(0, rise(-9, 1.8) - 2, rise(-5, 1) - 2);
      const score = Math.min(80, -rise(38)) + Math.min(20, -rise(7))
        - 15 * footing - 30 * obstruction - 0.28 * Math.abs(y - 220);
      if (score > best) {
        best = score;
        x = i;
        z = j;
      }
    }
  }
  return { id: 2, x, z, yaw, pitch: -0.20, note: "Hold Space or Jump to glide. Bank right after three seconds to follow the pass." };
}

function arrakeenApproach(city) {
  return { id: 1, name: "Arrakeen", x: city.x - 140, z: city.z + 285, yaw: 0, pitch: 0.02,
    note: "The old capital backs onto the Shield Wall. The main gate is ahead; the landing field is to the east." };
}

export function createAtlasView({ terrain, player, controls, blocked, visit, startOpen }) {
  const sites = [
    wallOverlook(terrain),
    ...(terrain.city ? [arrakeenApproach(terrain.city)] : []),
    { id: 4, x: 3275, z: 2700, yaw: -0.38, note: "Long, wind-shaped crests rise to twice the height of the basin dunes." },
    { id: 3, x: -2720, z: 190, yaw: -0.63, note: "A pan of fractured white salt lies beneath the western rim." },
    { id: 1, x: 1180, z: -3690, yaw: 2.94, note: "Open sand runs between isolated outcrops north of the wall." },
    { id: 0, x: -700, z: -700, yaw: -1.06, note: "Both bases and the original spice race occupy this protected area." },
    ...(terrain.city ? [{ id: 1, name: "Spaceport", ...guildPort(terrain.city), yaw: 0, pitch: -0.05,
      note: "Arrakeen landing field. Press E at the lighter to travel to Caladan." }] : []),
  ];
  const toggle = document.createElement("button");
  toggle.id = "atlasToggle";
  toggle.textContent = "Atlas  ·  M";
  const dialog = document.createElement("dialog");
  dialog.id = "atlas";
  dialog.setAttribute("aria-labelledby", "atlasTitle");
  dialog.innerHTML = `
    <section class="chart">
      <canvas aria-label="Shaded relief of the eight kilometre sector"></canvas>
      <div class="north" aria-hidden="true">N<br>↑</div>
      <span class="scale">1 km</span>
      <i class="here" title="Your position"></i><i class="target"></i>
    </section>
    <section class="atlas-tools">
      <header><span>Spice Jam &nbsp; / &nbsp; Survey 01</span><button class="dismiss" aria-label="Close atlas">×</button></header>
      <h1 id="atlasTitle">Arrakis</h1>
      <div class="atlas-sub">8 × 8 km &nbsp; · &nbsp; Seed ${terrain.atlas.seed.toString(16).toUpperCase().padStart(6, "0")}</div>
      <div class="atlas-modes"><button data-mode="visit">Explore</button><button data-mode="paint">Paint regions</button></div>
      <p class="guide"></p>
      <div class="atlas-sites"></div>
      <div class="atlas-changes"><button class="undo">Undo stroke</button><button class="reset">Restore original</button></div>
      <div class="atlas-readout" aria-live="polite"><strong></strong><span></span><p></p></div>
      <button class="land"></button>
    </section>`;
  document.body.append(toggle, dialog);
  const find = selector => dialog.querySelector(selector);
  const chart = find(".chart");
  const canvas = find("canvas");
  const scratch = { ...terrain };
  const original = Atlas.create(terrain.atlas.seed).cells;
  const undo = [];
  let selected = sites[0], painting = false, brush = 2, pointer = null;
  const buttons = sites.map((site, n) => {
    const region = Atlas.REGIONS[site.id];
    const pin = document.createElement("button");
    pin.className = "site-pin";
    pin.setAttribute("aria-label", "Visit " + (site.name ?? region.name));
    const number = document.createElement("span");
    number.textContent = n + 1;
    pin.append(number);
    pin.style.left = percent(site.x);
    pin.style.top = percent(site.z);
    pin.onclick = () => choose(site);
    chart.append(pin);
    const button = document.createElement("button");
    button.dataset.region = site.name ?? site.id;
    button.innerHTML = `<i style="background:${region.color}"></i>${site.name ?? region.name}<span>0${n + 1}</span>`;
    button.onclick = () => choose(site);
    find(".atlas-sites").append(button);
    return { button, pin, site };
  });
  function choose(site) {
    if (painting) brush = site.id;
    else selected = site;
    refresh();
  }

  function refresh() {
    const { x, z } = selected;
    const s = Atlas.sample(scratch.atlas, x, z);
    const id = Atlas.dominant(s);
    const y = GameWorld.groundHeight(scratch, x, z);
    const rock = Atlas.isRock(s) || terrain.rockPatches.some(p => Math.hypot(x - p.x, z - p.z) <= p.radius);
    const changed = scratch.atlas.cells.some((value, i) => value !== terrain.atlas.cells[i]);
    const reason = blocked();
    chart.classList.toggle("painting", painting);
    for (const { pin, button, site } of buttons) {
      button.setAttribute("aria-pressed", painting ? brush === site.id : site === selected);
      pin.setAttribute("aria-pressed", site === selected);
      button.hidden = painting && site.id === 0;
      pin.hidden = painting;
      if (site.name) button.hidden = painting; // a place, not a kind of ground to paint
    }
    for (const button of dialog.querySelectorAll("[data-mode]")) {
      button.setAttribute("aria-pressed", (button.dataset.mode === "paint") === painting);
    }
    find(".guide").textContent = painting
      ? "Choose a brush and drag outside the dashed race area. Each grid sample spans 250 m."
      : "Pick a survey point or select any spot on the map. The blue dot marks your position.";
    find(".target").style.left = percent(x);
    find(".target").style.top = percent(z);
    find(".atlas-changes").hidden = !painting;
    find(".undo").disabled = !undo.length;
    find(".reset").disabled = !scratch.atlas.cells.some((v, i) => v !== original[i]);
    find(".atlas-readout strong").textContent = (selected.name ?? Atlas.REGIONS[id].name) + (rock ? "  ·  Solid ground" : "  ·  Sand");
    find(".atlas-readout span").textContent = `X ${x}  /  Z ${z}  /  ${Math.round(y)} m elevation`;
    find(".atlas-readout p").textContent = reason || (painting
      ? "Solo edits stay in this URL after you enter. Closing the atlas discards unapplied changes."
      : selected.id === id ? selected.note : rock ? "Solid ground interrupts a worm ride." : "Movement on sand can draw the worm.");
    find(".land").textContent = changed ? "Apply & explore  →" : "Explore here  →";
    find(".land").disabled = !!reason;
  }

  function render() {
    drawRelief(canvas, scratch);
    refresh();
  }
  function open() {
    if (dialog.open) return;
    if (controls.isLocked) controls.unlock();
    scratch.atlas = Atlas.create(terrain.atlas.seed, terrain.atlas.cells.join(""));
    undo.length = 0;
    painting = false;
    pointer = null;
    const { x, z } = player.position;
    const here = find(".here");
    here.style.left = percent(x);
    here.style.top = percent(z);
    here.title = "Your position · X " + Math.round(x) + " / Z " + Math.round(z);
    dialog.showModal();
    // Move only the number when a survey pin coincides with the player.
    const scale = chart.clientWidth / Atlas.SIZE;
    for (const { pin, site } of buttons) {
      pin.classList.toggle("near-player", Math.hypot(x - site.x, z - site.z) * scale < 15);
    }
    dialog.scrollTop = 0;
    render();
  }
  function locate(event) {
    const box = chart.getBoundingClientRect();
    const axis = v => Math.round(Math.max(24 - half, Math.min(half - 24, (v - 0.5) * Atlas.SIZE)));
    const x = axis((event.clientX - box.left) / box.width);
    const z = axis((event.clientY - box.top) / box.height);
    return { x, z, yaw: Math.atan2(x, z) };
  }
  function stroke(event) {
    const spot = locate(event);
    if (!painting) {
      selected = spot;
      refresh();
      return;
    }
    if (Math.max(Math.abs(spot.x), Math.abs(spot.z)) <= Atlas.CORE / 2) return;
    selected = spot;
    // Draw feedback immediately. Recompute the shaded relief once per stroke.
    const g = canvas.getContext("2d");
    g.fillStyle = Atlas.REGIONS[brush].color;
    const pixel = canvas.width / Atlas.SIZE;
    Atlas.paint(scratch.atlas, spot.x, spot.z, brush, (x, z) => {
      const width = Atlas.STEP * pixel;
      g.fillRect((x + half) * pixel - width / 2, (z + half) * pixel - width / 2, width, width);
    });
  }
  canvas.onpointerdown = event => {
    if (pointer !== null || event.button !== 0) return;
    pointer = event.pointerId;
    canvas.setPointerCapture(pointer);
    if (painting) {
      undo.push(scratch.atlas.cells.slice());
      if (undo.length > 32) undo.shift();
    }
    stroke(event);
  };
  canvas.onpointermove = event => { if (event.pointerId === pointer) stroke(event); };
  canvas.onlostpointercapture = event => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    if (painting) render();
  };
  find(".undo").onclick = () => { scratch.atlas.cells.set(undo.pop()); render(); };
  find(".reset").onclick = () => { undo.push(scratch.atlas.cells.slice()); scratch.atlas.cells.set(original); render(); };
  for (const button of dialog.querySelectorAll("[data-mode]")) {
    button.onclick = () => { painting = button.dataset.mode === "paint"; refresh(); };
  }
  find(".dismiss").onclick = () => dialog.close();
  find(".land").onclick = () => {
    if (blocked()) return;
    const changed = scratch.atlas.cells.some((v, i) => v !== terrain.atlas.cells[i]);
    if (changed) {
      const url = new URL(location.href);
      url.searchParams.set("seed", terrain.atlas.seed.toString(16));
      if (scratch.atlas.cells.some((v, i) => v !== original[i])) url.searchParams.set("chart", scratch.atlas.cells.join(""));
      else url.searchParams.delete("chart");
      history.replaceState(null, "", url);
    }
    dialog.close();
    visit(selected, changed ? scratch.atlas : null);
    controls.lock();
  };
  for (const element of [toggle, dialog]) {
    for (const type of ["pointerdown", "pointerup", "click"]) element.addEventListener(type, e => e.stopPropagation());
  }
  toggle.onclick = open;
  document.addEventListener("keydown", event => {
    if (event.code === "KeyM" && !event.repeat) {
      if (dialog.open) dialog.close();
      else open();
    }
    if (dialog.open) event.stopImmediatePropagation();
  }, true);
  if (startOpen) open();
  return dialog;
}
