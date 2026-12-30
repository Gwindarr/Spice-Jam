// Keyboard, mouse and touch input, and the start overlay.
import * as THREE from "three";
import { enableAudio } from "./audio.js";
import { CONFIG, DEFAULT_OVERLAY_COPY, IS_MOBILE, OPERATION, PAGE_PARAMS } from "./config.js";
import { foldGlider, jumpFromWorm, openGlider } from "./glider.js";
import { equipWeapon, tryPrimaryAttack } from "./knife.js";
import {
  CAMERA_BASE_FOV, camera, controls, blowingSand, dustFX, flight, mobileInput, player, portalSystem, postFX, raptorWeapons, renderer, sfx,
  spiceObjective,
} from "./main.js";
import { toggleShieldVisual } from "./shield.js";
import { isNearDepot } from "./spice.js";
import { glider, keyState, mp, state, ui, wormRide } from "./state.js";
import { tryDeployThumper } from "./thumper.js";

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
  const yawSensitivity = 0.0042;
  const pitchSensitivity = 0.0035;
  mobileInput.lookYaw -= dx * yawSensitivity;
  const previousPitch = mobileInput.lookPitch;
  mobileInput.lookPitch = THREE.MathUtils.clamp(
    mobileInput.lookPitch - (dy * pitchSensitivity),
    -1.18,
    0.58
  );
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
  raptorWeapons.release();
  state.lasgunFiring = false;
  sfx.lasgunHum.stop();
}

function startPrimaryAttack() {
  enableAudio();
  return tryPrimaryAttack();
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
      if (pressed && wormRide.active && glider.enabled) deployWing();
      else setInteractPressed(pressed);
    },
    onEquipWeapon: (weapon) => {
      enableAudio();
      equipWeapon(weapon);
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

export function bindEvents() {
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
    enableAudio();
    keyState.Shift = event.shiftKey;
    keyState.Control = event.ctrlKey;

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
      if (/^Digit[1-8]$/.test(event.code)) {
        raptorWeapons.ordnance.fit(Number(event.code[5]) - 1);
        return;
      }
      if (event.code === "KeyF") { raptorWeapons.secondary(); return; }
    }
    if (event.code === "Digit1" && !event.repeat) {
      equipWeapon("knife");
    }
    if (event.code === "Digit2" && !event.repeat) {
      equipWeapon("maula");
    }
    if (event.code === "Digit3" && !event.repeat) {
      equipWeapon("lasgun");
    }
    if (event.code === "Digit4" && !event.repeat) equipWeapon("rifle");
    if (event.code === "Digit5" && !event.repeat && !flight.piloting) equipWeapon("launcher");
    if (event.code === "KeyF" && !event.repeat) {
      toggleShieldVisual();
    }
    if (event.code === "KeyH" && !event.repeat) {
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
      tryPrimaryAttack();
    });

    document.addEventListener("pointerup", (event) => {
      if (event.button === 2) raptorWeapons.releaseSecondary();
      if (event.button !== 0) return;
      endPrimaryAttack();
    });
  }

  const startFromOverlay = (event) => {
    if (event.target.closest("a, summary, details")) return;
    event?.preventDefault?.();
    enableAudio();
    controls.lock();
  };

  if (IS_MOBILE) {
    ui.overlay.addEventListener("pointerup", startFromOverlay);
  } else {
    ui.overlay.addEventListener("click", startFromOverlay);
  }

  ui.resumeHint.addEventListener("click", () => {
    controls.lock();
  });

  // After the first start, clicking anywhere on the game view resumes, not just the hint.
  renderer.domElement.addEventListener("click", () => {
    if (state.hasPlayed && !controls.isLocked) controls.lock();
  });

  ui.devHudToggle.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    setDevHudCollapsed(!ui.devHud.classList.contains("collapsed"));
  });

  controls.addEventListener("lock", () => {
    state.paused = false;
    state.hasPlayed = true;
    ui.overlay.classList.add("hidden");
    ui.resumeHint.classList.remove("visible");
    // Fire deferred initial plume event on first entry
    if (!mp.connected) spiceObjective.fireInitialPlumeEvent();
  });

  controls.addEventListener("unlock", () => {
    if (!mp.connected) state.paused = true;
    ui.resumeHint.textContent = (mp.connected ? "MATCH LIVE" : "PAUSED") + (IS_MOBILE ? " · TAP TO RESUME" : " · CLICK TO RESUME");
    clearMovementInput();
    ui.resumeHint.classList.add("visible");
  });

  const portalBody = portalSystem.hasInboundPortal
    ? "You arrived through a portal from another game. Step into the return portal to go back, or find the Vibe Jam portal to continue."
    : DEFAULT_OVERLAY_COPY.body;
  setOverlay(
    "Spice Jam",
    portalBody,
    DEFAULT_OVERLAY_COPY.hint,
    DEFAULT_OVERLAY_COPY.cta
  );
  if (!portalSystem.hasInboundPortal) prepareBriefing();
  ui.resumeHint.textContent = IS_MOBILE ? "PAUSED · TAP ANYWHERE TO RESUME" : "PAUSED · CLICK ANYWHERE TO RESUME";
  setDevHudCollapsed(true);
}

function prepareBriefing() {
  const heavy = PAGE_PARAMS.get("team") === "harkonnen";
  const mode = OPERATION ? (heavy ? "harkonnen" : "fremen") : PAGE_PARAMS.has("solo") ? "sandbox" : "race";
  const panel = ui.overlay.querySelector(".panel");
  ui.overlay.classList.add("briefing");
  ui.overlay.dataset.mode = mode;
  const label = document.createElement("div");
  label.className = "dispatch";
  label.textContent = "Spice Jam   /   " + ({
    race: "Multiplayer", sandbox: "Training grounds", fremen: "Fremen · Sietch Safra", harkonnen: "Harkonnen · Arrakeen",
  })[mode];
  panel.prepend(label);
  const [name, task, action, cta] = {
    fremen: ["Hold the pass", "Two enemy scouts are closing on West Watch. Keep the outpost alive, then silence the spice harvester.",
      "Leave the hall and board the Dragonfly, or cross the ridge on foot with your launcher.", "Defend West Watch"],
    harkonnen: ["Harvest escort", "Fremen raiders are closing on the harvester. Protect it, then find and disable both outposts.",
      "Board the Raptor on the landing field. Fly west and watch for the twin wind traps.", "Launch patrol"],
    race: ["Spice race", "Bring spice back to your team’s bank. The richest haul wins the five-minute race.",
      "Follow the compass. Hold E to harvest, then press E at the bank. Noise draws the worm.", "Join the race"],
    sandbox: ["Free flight", "Test your weapons, practice flying or explore the desert.", "Open Admin for aircraft and events. Open Atlas to travel.", "Enter sandbox"],
  }[mode];
  ui.overlayTitle.textContent = name;
  ui.overlayBody.textContent = task;
  ui.overlayHint.textContent = action;
  ui.overlayCta.textContent = cta;
  const guide = document.createElement("details");
  const toggle = document.createElement("summary");
  toggle.textContent = "Controls";
  const controls = document.createElement("p");
  controls.textContent = DEFAULT_OVERLAY_COPY.hint + (IS_MOBILE
    ? "\nTap E to board · Hold Up to take off"
    : "\nE to board · Space to take off · Click for guns · F for secondary weapon · X for aircraft shield");
  guide.append(toggle, controls);
  const nav = document.createElement("nav");
  nav.setAttribute("aria-label", "Choose a mission or game mode");
  for (const [id, text] of [["fremen","Fremen"], ["harkonnen","Harkonnen"], ["race","Race"], ["sandbox","Sandbox"]]) {
    const link = document.createElement("a");
    link.textContent = text;
    const params = new URLSearchParams(PAGE_PARAMS);
    for (const k of ["solo","sandbox","atlas","team","chart"]) params.delete(k);
    if (id !== "race") params.set("solo","");
    if (id === "sandbox") params.set("sandbox","");
    if (id === "harkonnen" || id === "fremen") params.set("team",id);
    if (id === "race") params.delete("seed");
    link.href = "?" + params;
    if (id === mode) link.setAttribute("aria-current","page");
    nav.append(link);
  }
  panel.append(guide, nav);
}

function clearMovementInput() {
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

function setOverlay(title, body, hint, cta) {
  ui.overlayTitle.textContent = title;
  ui.overlayBody.textContent = body;
  ui.overlayHint.textContent = hint;
  ui.overlayCta.textContent = cta;
  document.body.classList.remove("spice-booting");
}

function setDevHudCollapsed(collapsed) {
  ui.devHud.classList.toggle("collapsed", collapsed);
  ui.devHudToggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
}

function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  postFX?.setSize();
  dustFX.setViewport(window.innerHeight, CAMERA_BASE_FOV);
  blowingSand.setViewport(window.innerHeight, CAMERA_BASE_FOV);
}
