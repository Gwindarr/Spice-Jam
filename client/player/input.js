// Keyboard, mouse and touch input, and the start overlay.
import { cancelRoll, tapControl } from "./roll.js";
import * as THREE from "three";
import { enableAudio } from "../audio/bank.js";
import { CONFIG, IS_MOBILE, OPERATION, PAGE_PARAMS } from "../config.js";
import { foldGlider, jumpFromWorm, openGlider } from "./glider.js";
import { touchLook } from "./mobile-controls.js";
import { toggleShieldVisual } from "../weapons/shield.js";
import { isNearDepot } from "../missions/spice.js";
import { glider, keyState, mp, state, ui, wormRide } from "../state.js";
import { holdTrigger, releaseTrigger } from "../weapons/trigger.js";
import { tryDeployThumper } from "../worms/thumper.js";

let camera, controls, flight, mobileInput, player, portalSystem, raptorWeapons, sfx, spiceObjective, weaponController;
export function configureInput(dependencies) {
  ({ camera, controls, flight, mobileInput, player, portalSystem, raptorWeapons, sfx, spiceObjective, weaponController } = dependencies);
}

export function createMobileInput(camera) {
  return {
    moveX: 0, moveY: 0, boost: false, magnitude: 0,
    lookYaw: camera.rotation.y, lookPitch: camera.rotation.x, active: false,
  };
}

export function createMobileControlsShim() {
  const emitter = new EventTarget();
  return {
    isLocked: false,
    lock() {
      if (this.isLocked) return;
      this.isLocked = true;
      emitter.dispatchEvent(new Event("lock"));
    },
    unlock() {
      if (!this.isLocked) return;
      this.isLocked = false;
      emitter.dispatchEvent(new Event("unlock"));
    },
    addEventListener(type, listener) {
      emitter.addEventListener(type, listener);
    },
    removeEventListener(type, listener) {
      emitter.removeEventListener(type, listener);
    },
  };
}

export function syncMobileLookFromCamera() {
  if (!IS_MOBILE) return;
  camera.rotation.order = "YXZ";
  mobileInput.lookYaw = camera.rotation.y;
  mobileInput.lookPitch = THREE.MathUtils.clamp(camera.rotation.x, -1.18, 0.58);
}

function setMobileMoveInput(x, y, boost = false) {
  if (!IS_MOBILE) return;
  const nx = THREE.MathUtils.clamp(x, -1, 1);
  const ny = THREE.MathUtils.clamp(y, -1, 1);
  mobileInput.moveX = nx;
  mobileInput.moveY = ny;
  mobileInput.boost = boost;
  mobileInput.magnitude = THREE.MathUtils.clamp(Math.hypot(nx, ny), 0, 1);
  mobileInput.active = mobileInput.magnitude > 0.001;
}

function clearMobileMoveInput() {
  if (!IS_MOBILE) return;
  mobileInput.moveX = 0;
  mobileInput.moveY = 0;
  mobileInput.boost = false;
  mobileInput.magnitude = 0;
  mobileInput.active = false;
}

function applyMobileLookDelta(dx, dy) {
  if (!IS_MOBILE || !controls.isLocked || state.paused) return;
  const previousPitch = mobileInput.lookPitch;
  touchLook(mobileInput, dx, dy);
  camera.rotation.order = "YXZ";
  camera.rotation.y = mobileInput.lookYaw;
  // Apply touch as a delta, just like mouse look, to preserve the current
  // climbing/ledge adjustment until the camera eases it out.
  camera.rotation.x += mobileInput.lookPitch - previousPitch;
}

function setJumpHeld(held) {
  keyState.Space = held;
  if (!held) glider.hold = -1;
}

function deployWing(tapped = false) {
  if (!openGlider(tapped)) return false;
  glider.hold = -1;
  endPrimaryAttack();
  return true;
}

function queueJump() {
  if (state.paused || !controls.isLocked) return;
  if (glider.active) {
    if (glider.spread === 1) foldGlider(true);
    return;
  }
  if (glider.enabled) glider.hold = 0;
  if (wormRide.active) {
    if (!jumpFromWorm()) wormRide.leapQueued = true;
    return;
  }
  if (!player.userData.grounded && player.userData.coyoteTimer <= 0 && deployWing(true)) return;
  player.userData.jumpBuffer = CONFIG.playerJumpBuffer;
}

export function updateGlideInput(dt, belt) {
  if (glider.hold < 0 || !keyState.Space || glider.active) return;
  glider.hold += dt;
  if (glider.hold >= 0.22 && !player.userData.grounded && (!belt || glider.wormLeap)) deployWing();
}

function endPrimaryAttack() {
  releaseTrigger();
  raptorWeapons.release();
  state.lasgunFiring = false;
  sfx.lasgunHum.stop();
}

function startPrimaryAttack() {
  enableAudio();
  return weaponController.tryPrimaryAttack();
}

function setInteractPressed(pressed) {
  // Preserve a quick tap even when the key is already up on the next frame.
  if (pressed && !state.paused && controls.isLocked) state.flightInteractQueued = true;
  if (pressed && !wormRide.active && !glider.active && !flight.piloting && !state.paused && controls.isLocked) {
    // An E tap can begin and end between frames. Never queue a ride from either bank platform.
    state.depositQueued = state.spiceCarry > 0 && isNearDepot();
    wormRide.mountBuffer = GameWorld.isOnBasePlatform(player.position.x, player.position.z) ? 0 : 0.35;
  }
  // E gets you off whatever you are riding. (The touch button launches the wing instead.)
  if (pressed && wormRide.active && !IS_MOBILE) wormRide.leapQueued = true;
  keyState.KeyE = Boolean(pressed);
}

export async function initMobileControlScheme() {
  if (!IS_MOBILE) return;
  syncMobileLookFromCamera();
  const { initMobileControls } = await import("./mobile-controls.js");
  return initMobileControls({
    controls,
    isPiloting: () => flight.piloting,
    isPassenger: () => flight.passenger,
    thopter: () => flight.pilot?.armed ? flight.pilot : null,
    onSecondary: raptorWeapons.secondary,
    onSecondaryEnd: raptorWeapons.releaseSecondary,
    onMove: setMobileMoveInput,
    onLookDelta: applyMobileLookDelta,
    onJump: queueJump,
    onJumpHold: setJumpHeld,
    onDive: held => { glider.touchDive = held; },
    onPrimaryStart: startPrimaryAttack,
    onPrimaryEnd: endPrimaryAttack,
    onInteractChange: pressed => {
      if (pressed && wormRide.active && glider.enabled && !mp.connected) deployWing();
      else setInteractPressed(pressed);
    },
    onEquipWeapon: (weapon) => {
      enableAudio();
      weaponController.equipWeapon(weapon);
    },
    onToggleShield: () => {
      enableAudio();
      toggleShieldVisual();
    },
    onDeployThumper: () => {
      enableAudio();
      if (flight.piloting) raptorWeapons.aimThumper();
      else tryDeployThumper();
    },
    onReleaseThumper: raptorWeapons.releaseThumper,
  });
}

export function bindEvents(canvas, onWindowResize) {
  ui.vehicleShield.addEventListener("click", event => {
    event.stopPropagation();
    if (controls.isLocked && !state.paused) flight.toggleShield();
  });
  window.addEventListener("resize", onWindowResize);
  // A key released in another app or tab may never send us a keyup.
  window.addEventListener("blur", clearMovementInput);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearMovementInput();
  });

  document.addEventListener("keydown", (event) => {
    // V also crouches. Keep Ctrl+V from opening paste UI when already crouched.
    if (event.code === "KeyV" && controls.isLocked && !state.paused) event.preventDefault();
    if (event.target === ui.overlayCta) return;
    enableAudio();
    keyState.Shift = event.shiftKey;
    keyState.Control = event.ctrlKey;

    if ((event.code === "ControlLeft" || event.code === "ControlRight") && !event.repeat &&
        controls.isLocked && !state.paused && !flight.piloting && !wormRide.active && player.userData.grounded) {
      tapControl(player, performance.now());
    }
    if (event.code === "KeyG" && !event.repeat) deployWing();
    if (event.code === "Space") {
      event.preventDefault();
      if (!event.repeat) queueJump();
    }

    if (event.code === "KeyE" && !event.repeat) setInteractPressed(true);
    if (event.code in keyState && !event.repeat) {
      keyState[event.code] = true;
    }

    if (event.code === "KeyQ" && !event.repeat) {
      if (flight.piloting) raptorWeapons.aimThumper();
      else tryDeployThumper();
    }
    if (flight.piloting && event.code === "KeyX" && !event.repeat && controls.isLocked && !state.paused) {
      flight.toggleShield();
      return;
    }
    if (flight.gunner && !event.repeat && controls.isLocked && !state.paused) {
      if (/^Digit[0-9]$/.test(event.code)) {
        raptorWeapons.ordnance.fit((Number(event.code[5]) + 9) % 10);
        return;
      }
      if (event.code === "KeyF") { raptorWeapons.secondary(); return; }
    }
    if (event.code === "Digit1" && !event.repeat) {
      weaponController.equipWeapon("knife");
    }
    if (event.code === "Digit2" && !event.repeat) {
      weaponController.equipWeapon("maula");
    }
    if (event.code === "Digit3" && !event.repeat) {
      weaponController.equipWeapon("lasgun");
    }
    if (event.code === "Digit4" && !event.repeat) weaponController.equipWeapon("rifle");
    if (event.code === "Digit5" && !event.repeat && !flight.piloting) weaponController.equipWeapon("launcher");
    if (event.code === "KeyF" && !event.repeat) {
      toggleShieldVisual();
    }
    if (event.code === "KeyH" && !event.repeat) {
      releaseTrigger();
      state.holstered = !state.holstered;
    }
  });

  document.addEventListener("keyup", (event) => {
    keyState.Shift = event.shiftKey;
    keyState.Control = event.ctrlKey;

    if (event.code === "Space") setJumpHeld(false);
    if (event.code === "KeyF") raptorWeapons.releaseSecondary();
    if (event.code === "KeyQ") raptorWeapons.releaseThumper();
    if (event.code in keyState) {
      keyState[event.code] = false;
    }
  });

  if (!IS_MOBILE) {
    document.addEventListener("contextmenu", event => {
      if (flight.pilot?.armed && controls.isLocked) event.preventDefault();
    });
    document.addEventListener("pointerdown", (event) => {
      enableAudio();
      if (event.button === 2 && flight.pilot?.armed) raptorWeapons.secondary();
      if (event.button !== 0) return;
      holdTrigger();
      weaponController.tryPrimaryAttack();
    });

    document.addEventListener("pointercancel", endPrimaryAttack);
    document.addEventListener("pointerup", (event) => {
      if (event.button === 2) raptorWeapons.releaseSecondary();
      if (event.button !== 0) return;
      endPrimaryAttack();
    });
  }

  ui.overlay.addEventListener("click", (event) => {
    if (event.target.closest("a, summary, details")) return;
    enableAudio();
    controls.lock();
  });

  // After the first start, clicking anywhere on the game view resumes, not just the hint.
  canvas.addEventListener("click", () => {
    if (state.hasPlayed && !controls.isLocked) controls.lock();
  });

  ui.devHudToggle.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    setDevHudCollapsed(!ui.devHud.classList.contains("collapsed"));
  });

  controls.addEventListener("lock", () => {
    document.body.classList.remove("solo-paused");
    state.paused = false;
    state.hasPlayed = true;
    // Chrome may leave the hidden Play button focused for one more frame.
    ui.overlayCta.blur();
    ui.overlay.classList.add("hidden");
    // Fire deferred initial plume event on first entry
    if (!mp.connected) spiceObjective.fireInitialPlumeEvent();
  });

  controls.addEventListener("unlock", () => {
    if (!mp.connected) {
      state.paused = true;
      document.body.classList.add("solo-paused");
    }
    clearMovementInput();
  });

  if (portalSystem.hasInboundPortal) {
    ui.overlayBody.textContent = "Use the return portal to go back.";
  } else if (OPERATION) {
    prepareBriefing();
  }
  document.body.classList.remove("spice-booting");
  setDevHudCollapsed(true);
}

// A mission started from the in-game test menu opens with its orders.
function prepareBriefing() {
  const mode = PAGE_PARAMS.get("team") === "harkonnen" ? "harkonnen" : "fremen";
  const panel = ui.overlay.querySelector(".panel");
  ui.overlay.classList.add("briefing");
  ui.overlay.dataset.mode = mode;
  const label = document.createElement("div");
  label.className = "dispatch";
  label.textContent = "Spice Jam   /   " + { fremen: "Fremen · Sietch Safra", harkonnen: "Harkonnen · Arrakeen" }[mode];
  panel.prepend(label);
  const [name, task, action, cta] = {
    fremen: ["Hold the pass", "Two enemy scouts are closing on West Watch. Keep the outpost alive, then silence the spice harvester.",
      "Leave the hall and board the Dragonfly, or cross the ridge on foot with your launcher.", "Defend West Watch"],
    harkonnen: ["Harvest escort", "Protect the harvester from a Fremen ambush, then disable the generators at two Fremen outposts.",
      "Fly the Raptor west. Watch for moving sand and gliders off the Shield Wall.", "Launch patrol"],
  }[mode];
  ui.overlayTitle.textContent = name;
  ui.overlayBody.textContent = task;
  ui.overlayHint.textContent = action;
  ui.overlayCta.textContent = cta;
  const guide = document.createElement("details");
  const toggle = document.createElement("summary");
  toggle.textContent = "Controls";
  const controls = document.createElement("p");
  controls.textContent = IS_MOBILE
    ? "Move with the left pad · Look on the right\nTap E to board · Hold Up to take off"
    : "WASD to move · Mouse to look\nE to board · Space to take off · Click for guns · F for secondary weapon · X for aircraft shield";
  guide.append(toggle, controls);
  panel.append(guide);
}

export function clearMovementInput() {
  cancelRoll(player.userData);
  raptorWeapons.releaseSecondary();
  raptorWeapons.releaseThumper(true);
  glider.hold = -1;
  glider.touchDive = false;
  wormRide.mountBuffer = 0;
  wormRide.leapQueued = false;
  state.depositQueued = false;
  state.flightInteractQueued = false;
  for (const code of Object.keys(keyState)) {
    keyState[code] = false;
  }
  clearMobileMoveInput();
  endPrimaryAttack();
  player.userData.jumpBuffer = 0;
}

function setDevHudCollapsed(collapsed) {
  ui.devHud.classList.toggle("collapsed", collapsed);
  ui.devHudToggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
}
