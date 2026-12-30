// Browsers sometimes report one huge, false mouse movement while the pointer is locked, most
// often on a click. Unfiltered, that throws the view at the sky or the sand in a single frame.
// This drops such readings before the look controls see them.
const QUIET_MS = 100;   // after this long without movement the mouse counts as at rest
const SPIKE = 150;      // pixels in one reading before it can be suspect
const RAMP = 5;         // a real flick builds up: each reading is within a few times the last

export function createLookFilter() {
  let last = 0, at = -Infinity;
  // True when this reading should be ignored.
  return function spike(dx, dy, now) {
    const size = Math.hypot(dx, dy);
    const before = now - at > QUIET_MS ? 0 : last;
    const bad = size > SPIKE && size > before * RAMP + 60;
    if (!bad) { last = size; at = now; }
    return bad;
  };
}

// onDrop(size) is told about each ignored reading.
export function guardLook(doc, onDrop) {
  const spike = createLookFilter();
  doc.addEventListener("mousemove", (event) => {
    if (!doc.pointerLockElement) return;
    if (!spike(event.movementX || 0, event.movementY || 0, event.timeStamp)) return;
    event.stopImmediatePropagation();
    onDrop?.(Math.round(Math.hypot(event.movementX, event.movementY)));
  }, true);
}
