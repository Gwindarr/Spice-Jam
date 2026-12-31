// A desktop hold repeats only the rifle press that started it. A draw-only
// click, boarding, or switching weapons must not leave the trigger down.
import { controls, flight } from "../main.js";
import { tryProjectileAttack } from "./maula.js";
import { isHolstered } from "../player/movement.js";
import { state } from "../state.js";

let held = false;

function canRepeat() {
  return !state.paused && controls.isLocked && !flight.piloting && !state.pvpDead &&
    state.equippedWeapon === "rifle" && state.rifleAmmo > 0 && !isHolstered();
}

export function holdTrigger() {
  held = canRepeat();
}

export function releaseTrigger() {
  held = false;
}

export function updateTrigger() {
  if (!held) return;
  if (!canRepeat()) return releaseTrigger();
  if (performance.now() >= state.nextRifleAt && !tryProjectileAttack()) releaseTrigger();
}
