// Solo test switches and authenticated multiplayer events on the API site.
const STYLE = `
  #adminToggle, #adminPanel { position: fixed; right: 16px; z-index: 40; font: 600 11px/1.2 "Trebuchet MS", sans-serif;
    letter-spacing: 0.08em; text-transform: uppercase; color: #f0d9a8; }
  #adminToggle { top: 64px; padding: 8px 12px; border-radius: 10px; border: 1px solid rgba(240, 200, 120, 0.35);
    background: rgba(24, 16, 10, 0.82); cursor: pointer; }
  #adminPanel { top: 104px; width: 232px; max-height: calc(100vh - 130px); overflow-y: auto; padding: 10px 12px 12px;
    border-radius: 12px; border: 1px solid rgba(240, 200, 120, 0.25); background: rgba(24, 16, 10, 0.88); display: none; }
  #adminPanel.open { display: block; }
  #adminPanel h4 { margin: 10px 0 6px; font-size: 10px; color: #b89a6a; }
  #adminPanel h4:first-child { margin-top: 0; }
  #adminPanel .row { display: flex; flex-wrap: wrap; gap: 5px; }
  #adminPanel button { flex: 1 1 auto; padding: 6px 8px; border-radius: 7px; border: 1px solid rgba(240, 200, 120, 0.3);
    background: rgba(70, 48, 26, 0.7); color: inherit; font: inherit; cursor: pointer; }
  #adminPanel button:hover { background: rgba(120, 82, 40, 0.85); }
  #adminPanel button.on { background: #c9963f; color: #20140a; }
  #adminPanel:not(.online) > .network { display: none; }
  #adminPanel.online > :not(.always) { display: none; }
  #adminPanel p { margin: 10px 0 0; font-size: 10px; text-transform: none; letter-spacing: 0; color: #b89a6a; }
`;

// ctx: { available(), team(), setTeam(team), teleport(x, z, yaw), bases, monuments,
//        setDayTime(t|null), callWorm(), restore(), storm: { control(action), describe() } }
export function createAdminPanel(ctx) {
  const style = document.createElement("style");
  style.textContent = STYLE;
  document.head.appendChild(style);

  const toggle = document.createElement("button");
  toggle.id = "adminToggle";
  toggle.type = "button";
  toggle.textContent = "Admin";
  const panel = document.createElement("div");
  panel.id = "adminPanel";
  document.body.append(toggle, panel);

  // Keep clicks here from reaching the game (which would attack or resume play).
  for (const element of [toggle, panel]) {
    for (const type of ["pointerdown", "pointerup", "click"]) {
      element.addEventListener(type, (event) => event.stopPropagation());
    }
  }

  function group(title, always = false) {
    const heading = document.createElement("h4");
    heading.textContent = title;
    const row = document.createElement("div");
    row.className = "row";
    if (always) { heading.classList.add("always"); row.classList.add("always"); }
    panel.append(heading, row);
    return row;
  }
  function button(row, label, run) {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = label;
    element.addEventListener("click", () => { run(); refresh(); });
    row.appendChild(element);
    return element;
  }

  // Test site only: start an activity from inside the game instead of from a start screen.
  const activityButtons = new Map();
  if (ctx.testSite) {
    const activityRow = group("Test activities", true);
    const seed = new URLSearchParams(location.search).get("seed");
    for (const [label, query] of ctx.activities) {
      activityButtons.set(query, button(activityRow, label, () => {
        window.location.search = query && seed ? query + "&seed=" + encodeURIComponent(seed) : query;
      }));
    }
  }

  if (ctx.testSite) {
    const events = group("Multiplayer events", true);
    const key = document.createElement("input");
    key.type = "password";
    key.placeholder = "API admin key";
    key.autocomplete = "off";
    key.setAttribute("aria-label", key.placeholder);
    key.style.cssText = "width:100%;padding:6px;background:#211509;color:#ffe0a5;border:1px solid #906b40";
    key.value = sessionStorage.getItem("spice-event-key") || "";
    key.addEventListener("keydown", e => e.stopPropagation());
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    events.append(key);
    for (const [label, action] of [["Call storm", "call"], ["Jump to peak", "peak"],
      ["Clear storm", "clear"], ["Call patrol", "patrol"], ["Clear patrol", "dismiss"], ["Call worm", "worm"]]) {
      button(events, label, () => {
        if (!key.value) { key.focus(); status.textContent = "Enter the API admin key"; return; }
        const socket = ctx.eventSocket();
        if (!socket?.connected) { status.textContent = "Connect to multiplayer first"; return; }
        const value = key.value;
        status.textContent = "Waiting for server…";
        socket.timeout(5000).emit("stormControl", { action, key: value }, (error, message) => {
          status.textContent = error ? "Server did not respond" : message;
          if (!error && message !== "Admin key required") sessionStorage.setItem("spice-event-key", value);
          else sessionStorage.removeItem("spice-event-key");
        });
      });
    }
    events.append(status);
    events.classList.add("network");
    events.previousElementSibling.classList.add("network");
  }

  const teamRow = group("Play as");
  const teamButtons = {
    fremen: button(teamRow, "Fremen · climb", () => ctx.setTeam("fremen")),
    harkonnen: button(teamRow, "Harkonnen · belt", () => ctx.setTeam("harkonnen")),
  };

  // Arrive just outside a formation, facing it, on the side nearest the map centre.
  function goNear(spot) {
    const length = Math.hypot(spot.x, spot.z) || 1;
    const x = spot.x - ((spot.x / length) * (spot.radius + 12));
    const z = spot.z - ((spot.z / length) * (spot.radius + 12));
    ctx.teleport(x, z, Math.atan2(-(spot.x - x), -(spot.z - z)));
  }
  const baseRow = group("Go to base");
  for (const base of ctx.bases) button(baseRow, base.label, () => ctx.teleport(base.x, base.z, 0));
  const rockRow = group("Go to rock formation");
  ctx.monuments.forEach((monument, index) => {
    const name = monument.archetype === "arch" ? "Arch" : "Spires";
    button(rockRow, `${name} ${index + 1}`, () => goNear(monument));
  });

  const timeRow = group("Time of day");
  let dayChoice = "Auto";
  const times = { Day: 0.03, Sunset: 0.235, Night: 0.5, Dawn: 0.76, Auto: null };
  const timeButtons = {};
  for (const [label, value] of Object.entries(times)) {
    timeButtons[label] = button(timeRow, label, () => { dayChoice = label; ctx.setDayTime(value); });
  }

  const wormRow = group("Worm");
  button(wormRow, "Call a worm to ride", () => ctx.callWorm());
  const stormRow = group("Storm");
  button(stormRow, "Call storm", () => ctx.storm.control("call"));
  button(stormRow, "Jump to peak", () => ctx.storm.control("peak"));
  button(stormRow, "Clear", () => ctx.storm.control("clear"));
  const stormLine = document.createElement("p");
  panel.appendChild(stormLine);
  setInterval(() => { if (panel.classList.contains("open")) stormLine.textContent = ctx.storm.describe(); }, 250);
  const combRow = group("Harvester");
  button(combRow, "Go to it (solo)", () => ctx.harvester.goTo());
  button(combRow, "Bring it here (solo)", () => ctx.harvester.bring());
  const combLine = document.createElement("p");
  panel.appendChild(combLine);
  setInterval(() => { if (panel.classList.contains("open")) combLine.textContent = ctx.harvester.describe(); }, 250);
  const selfRow = group("Me");
  button(selfRow, "Heal and refill", () => ctx.restore());
  const armory = group("Thopter testing");
  const access = button(armory, "All weapons", () => ctx.toggleWeapons());
  button(armory, "Arrakeen field", () => ctx.visitField());
  const hangar = group("Board thopter");
  for (const [label, suffix] of [["Solo", "-dragonfly-solo"], ["Dragonfly", "-dragonfly"], ["Raptor", ""]]) {
    button(hangar, label, () => ctx.boardThopter(ctx.team() + suffix));
  }

  const patrol = group("Harkonnen patrol");
  button(patrol, "Call patrol", () => ctx.patrol.control("start"));
  button(patrol, "Clear patrol", () => ctx.patrol.control("clear"));
  const note = document.createElement("p");
  note.textContent = "Solo play only. Esc frees the mouse; click the game to resume.";
  panel.appendChild(note);

  function refresh() {
    const usable = ctx.available();
    for (const [query, element] of activityButtons) element.classList.toggle("on", query === ctx.activity());
    const shown = usable || ctx.testSite;
    toggle.style.display = shown ? "" : "none";
    panel.classList.toggle("online", !usable);
    if (!shown) panel.classList.remove("open");
    access.classList.toggle("on", ctx.allWeapons());
    access.setAttribute("aria-pressed", String(ctx.allWeapons()));
    for (const [team, element] of Object.entries(teamButtons)) element.classList.toggle("on", ctx.team() === team);
    for (const [label, element] of Object.entries(timeButtons)) element.classList.toggle("on", dayChoice === label);
  }
  function setOpen(open) {
    panel.classList.toggle("open", open && (ctx.available() || ctx.testSite));
    refresh();
  }
  toggle.addEventListener("click", () => setOpen(!panel.classList.contains("open")));
  document.addEventListener("keydown", (event) => {
    if (event.code === "Backquote" && !event.repeat) setOpen(!panel.classList.contains("open"));
  });
  refresh();
  return { refresh, setOpen };
}
