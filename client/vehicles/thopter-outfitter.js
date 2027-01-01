// Arrakeen uses the same service rules online and offline. A preset requests
// the weapon and optional rack together so a rejected fit cannot leave half a kit.
import { flight, sfx } from "../main.js";
import { sendMoveUpdate } from "../multiplayer/connection.js";
import { mp, state } from "../state.js";

const kit = ThopterKit;
const slots = [
  { role: "Interceptor", weapon: "missile" },
  { role: "Beam fighter", weapon: "lasgun" },
  { role: "Minelayer", weapon: "mine" },
  { role: "Scout", weapon: "scout" },
  { role: "Hauler", weapon: "cargo" },
  { role: "Shuttle", weapon: "transport" },
  { role: "Thumper", toggle: true },
  { role: "Gunship", weapon: "cannon" },
  { role: "Prospector", weapon: "cargo", rack: true },
  { role: "Ambush", weapon: "mine", rack: true },
];

export function createOutfitter() {
  const menu = document.createElement("div");
  menu.id = "thopterRack";
  menu.hidden = true;
  const title = document.createElement("strong");
  menu.appendChild(title);
  let allWeapons = false, menuKey;
  const options = slots.map((slot, index) => {
    const button = document.createElement("button");
    button.dataset.kit = slot.rack ? slot.role.toLowerCase() : slot.weapon ?? "thumper";
    button.innerHTML = '<span></span><small></small><small></small>';
    // A finger can scroll a short screen without fitting the first item it touches.
    button.addEventListener("pointerdown", event => event.stopPropagation());
    button.addEventListener("click", event => {
      event.stopPropagation();
      fit(index);
    });
    menu.appendChild(button);
    return button;
  });
  document.body.appendChild(menu);

  function update(craft) {
    menu.hidden = !craft || (!flight.workshop && !(allWeapons && !mp.connected)) || state.paused;
    if (menu.hidden) return;
    const { frame, modelType } = craft;
    const current = kit.performance(craft);
    const kg = Math.round(current.kg), hp = Math.ceil(craft.health);
    const next = [modelType, craft.weapon, craft.thumper, flight.workshop, hp, kg].join("/");
    if (menuKey === next) return;
    menuKey = next;
    menu.classList.toggle("solo", !frame.bays);
    menu.classList.toggle("raptor", craft.thumperRack);
    title.textContent = (flight.workshop ? "Arrakeen" : "Admin") + "  /  " + frame.label +
      "  ·  " + hp + "/" + frame.hp + " hull  ·  " + kg + " kg  ·  " + Math.round(current.strafe) + " m/s strafe";
    let selected;
    options.forEach((button, i) => {
      const { role, weapon, toggle, rack } = slots[i];
      button.hidden = ((toggle || rack) && !craft.thumperRack) || (rack && !flight.workshop) || (kit.needsBay(weapon) && !frame.bays);
      if (button.hidden) return;
      const [name, equipment, stats] = button.children;
      name.textContent = ((i + 1) % 10) + "  " + role;
      if (toggle) {
        equipment.textContent = (craft.thumper ? "Remove" : "Add") + " rack";
        stats.textContent = "1 bay · " + kit.thumperKg + " kg";
        button.setAttribute("aria-pressed", String(craft.thumper));
        return;
      }
      const spec = kit.weapons[weapon];
      const thumper = rack || craft.thumper;
      const full = kit.previewLoadout(craft, weapon, thumper);
      const load = full.cargo ? full.cargo + " spice" : full.riders ? (full.riders + 1) + " seats"
        : spec.name + (full.payload ? " ×" + full.payload : "");
      equipment.textContent = load + (rack ? " + thumper" : "");
      const fuel = Math.round((full.burn - 1) * 100);
      stats.textContent = Math.round(full.kg) + " kg · " + Math.round(full.boost) + " m/s";
      button.title = "Full load · " + (fuel ? "Fuel +" + fuel + "%" : "Best range") +
        (spec.hull ? " · " + spec.hull + " hull damage" : "");
      const combined = craft.thumper && flight.workshop && slots.some(s => s.rack && s.weapon === weapon);
      const active = craft.weapon === weapon && Boolean(rack) === combined;
      if (active) selected = button.title;
      button.setAttribute("aria-pressed", String(active));
    });
    menu.dataset.note = "Mass · boost speed  /  " + (selected ?? "Full load");
  }

  function fit(index) {
    const craft = flight.gunner, slot = slots[index];
    if (!craft || state.paused || !slot) return;
    const { weapon, toggle, rack } = slot;
    if (!flight.workshop && (!(allWeapons && !mp.connected) || rack)) {
      flight.say("Change loadout at the Arrakeen landing field");
      return;
    }
    if ((toggle || rack) && !craft.thumperRack) return;
    const thumper = toggle ? !craft.thumper : rack;
    if (thumper && !kit.canFitThumper(craft)) return flight.say("Free one bay before loading a thumper");
    const blocked = weapon && kit.refitBlocked(craft, weapon);
    if (blocked) return flight.say(blocked);
    if (mp.connected) {
      sendMoveUpdate();
      mp.emit("thopterFit", { weapon, thumper });
    } else {
      if (thumper !== undefined) craft.thumper = thumper;
      if (weapon && flight.workshop) kit.service(craft, weapon);
      else if (weapon && craft.weapon !== weapon) Object.assign(craft, { weapon, payload: kit.capacity(craft.modelType, weapon) });
    }
    sfx.maulaReload.play();
  }
  return { update, fit, get enabled() { return allWeapons && !mp.connected; },
    toggle() { if (!mp.connected) allWeapons = !allWeapons; } };
}
