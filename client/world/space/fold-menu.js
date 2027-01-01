// The Guild asks where to. Shown beside the Navigator and in a Heighliner's hold;
// the pilot picks a destination by number, or by tapping it.
export function createFoldMenu() {
  const panel = document.createElement("div");
  panel.id = "foldMenu";
  document.body.appendChild(panel);
  let routes = null, open = false, shown = "";
  function choose(index) {
    const route = open && routes?.[index];
    if (!route) return;
    open = false;
    route.go();
  }
  window.addEventListener("keydown", (event) => {
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code);
    if (!open || !digit || !routes?.[digit[1] - 1]) return;
    event.preventDefault();
    event.stopPropagation(); // the number keys also draw weapons
    choose(digit[1] - 1);
  }, true);
  panel.addEventListener("pointerdown", (event) => {
    const item = event.target.closest("[data-route]");
    if (!item) return;
    event.stopPropagation();
    if (open) choose(Number(item.dataset.route));
    else open = true;
  });
  return {
    get open() { return open; },
    get available() { return Boolean(routes); },
    // Call every frame with the destinations on offer here, or null when there are none.
    offer(next, pressed) {
      routes = next?.length ? next : null;
      if (!routes) open = false;
      else if (pressed) open = !open;
      const html = !routes ? ""
        : !open ? '<div data-route="-1">GUILD NAVIGATOR · CHOOSE A DESTINATION (E)</div>'
        : "<h2>FOLD SPACE TO</h2>" + routes.map((route, i) =>
          `<div data-route="${i}"><b>${i + 1}</b>${route.label}</div>`).join("") + "<p>E · STAY</p>";
      if (html !== shown) {
        shown = panel.innerHTML = html;
        panel.classList.toggle("show", Boolean(routes));
        panel.classList.toggle("open", open);
      }
    },
  };
}
