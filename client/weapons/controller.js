import { CONFIG } from "../config.js";
import { glider, keyState, mp, state } from "../state.js";
import { tryKnifeAttack } from "./knife.js";
import { tryLasgunAttack } from "./lasgun.js";
import { projectileWeapons, tryProjectileAttack } from "./projectiles.js";
import { releaseTrigger, updateTrigger } from "./trigger.js";
import { setLauncherModel } from "./weapon-models.js";

export function createWeaponController(context) {
  const { climbing, flight, player, raptorWeapons, sfx, spaceSystem } = context;

  function fireProjectile() {
    return tryProjectileAttack(context);
  }

  function equipWeapon(weapon) {
    if (weapon !== "knife" && weapon !== "lasgun" && !Object.hasOwn(projectileWeapons, weapon)) return false;
    if (weapon === state.equippedWeapon) return false;
    const switchingOffMaula = state.equippedWeapon === "maula" && weapon !== "maula";
    if (switchingOffMaula && state.maulaReloadTimer > 0) {
      state.maulaReloadTimer = 0;
    }

    releaseTrigger();
    state.equippedWeapon = weapon;
    mp.emit("equipWeapon", { weapon });
    state.knifeTimer = 0;
    state.knifeHasHit = false;
    player.userData.armState.shotWeapon = null;
    state.lasgunFireTimer = 0;
    if (
      weapon === "maula" &&
      !state.maulaLoaded &&
      state.maulaReserveAmmo > 0 &&
      state.maulaReloadTimer <= 0
    ) {
      state.maulaReloadTimer = CONFIG.maulaReloadDuration;
    }
    const knifeRoot = player.userData.knifeRoot;
    const maulaRoot = player.userData.maulaRoot;
    const lasgunRoot = player.userData.lasgunRoot;
    if (knifeRoot) knifeRoot.visible = weapon === "knife";
    if (maulaRoot) maulaRoot.visible = weapon === "maula";
    player.userData.rifleRoot.visible = weapon === "rifle";
    player.userData.launcherRoot.visible = weapon === "launcher";
    if (weapon === "launcher") setLauncherModel(player.userData.launcherRoot, state.launcher.kind);
    if (lasgunRoot) lasgunRoot.visible = weapon === "lasgun";
    if (weapon === "knife") {
      sfx.knifeDraw.play({ volumeMultiplier: 0.9 });
    }
    return true;
  }

  function tryPrimaryAttack() {
    if (player.userData.cloakUntil) {
      keyState.KeyV = false;
      return false;
    }
    if (player.userData.rollPhase || player.userData.shore || player.userData.swimming || player.userData.sailing) return false;
    if (climbing.state.mode === "hands" || climbing.state.mode === "mantle") return false; // both hands are on the rock
    if (flight.piloting) return raptorWeapons.pull();
    if (glider.active) return false; // both hands are on the controls
    if (spaceSystem?.isGuildPeaceActive?.()) { spaceSystem.notifyGuildPeace(); return false; }
    if (state.holstered) { state.holstered = false; return false; } // the first click draws
    if (state.equippedWeapon === "lasgun") {
      return tryLasgunAttack();
    }
    if (Object.hasOwn(projectileWeapons, state.equippedWeapon)) {
      return fireProjectile();
    }
    return tryKnifeAttack();
  }

  return { equipWeapon, tryPrimaryAttack, updateTrigger: () => updateTrigger(fireProjectile) };
}
