// The rifle fires for as long as the trigger is held, at one steady rate. Before this it fired
// once a click and silently dropped any click made during its lockout, so its rhythm was uneven.
import { controls, flight } from "./main.js";
import { tryProjectileAttack } from "./maula.js";
import { glider, state } from "./state.js";

let held = false;

export function watchTrigger(doc) {
  doc.addEventListener("pointerdown", (event) => { if (event.button === 0) held = true; });
  doc.addEventListener("pointerup", (event) => { if (event.button === 0) held = false; });
  doc.addEventListener("pointerlockchange", () => { if (!doc.pointerLockElement) held = false; });
}

export function updateTrigger() {
  if (!held || state.paused || !controls.isLocked) return;
  if (state.equippedWeapon !== "rifle" || state.holstered || !state.rifleAmmo) return;
  if (flight.piloting || glider.active || performance.now() < state.nextRifleAt) return;
  tryProjectileAttack();
}
