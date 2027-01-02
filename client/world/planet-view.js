import { CONFIG } from "../config.js";
import { caladan, caladanFooting, onCaladan } from "./planets.js";

// Orbit hides the surface altogether. During descent the city can still be
// beyond the loaded tiles even after the ground under the camera returns.
export function createSurfaceVisibility({ terrain, arrakeen, settlements, flight, isTerrainVisibleAt }) {
  return function updateSurfaceVisibility() {
    const site = terrain.city;
    if (arrakeen) arrakeen.group.visible = isTerrainVisibleAt(site.x, site.z, site.halfX, site.halfZ);
    if (settlements) for (const { site, group } of settlements.models) {
      group.visible = isTerrainVisibleAt(site.x, site.z, site.radius, site.radius);
    }
    for (const { model, mode, down, skidOffset } of flight.crafts) {
      const { x, y, z } = model.group.position;
      const parked = mode === "landed" && !GameWorld.isOnHeighlinerDeck(x, y - skidOffset, z);
      const inCity = arrakeen && Math.abs(x - site.x) <= site.halfX && Math.abs(z - site.z) <= site.halfZ;
      const surfaceVisible = onCaladan(x, z) ? caladan.world?.active
        : inCity ? arrakeen.group.visible : isTerrainVisibleAt(x, z);
      model.group.visible = !down && (!parked || surfaceVisible);
    }
  };
}

export function createPlanetView({
  scene, renderer, camera, player, flight, mp, state, mobile,
  sun, hemiLight, fillLight, moonLight, skyDome, stars, blowingSand, atmosphere, setTerrainVisible,
  foldGlider, climbing, syncMobileLookFromCamera, updateCameraRig,
}) {
  const desertFog = scene.fog;
  function setPlanet(overseas) {
    caladan.world.setActive(overseas);
    scene.fog = overseas ? caladan.world.fog : desertFog;
    for (const item of [sun, hemiLight, fillLight, moonLight, skyDome.mesh, stars, blowingSand.group,
      ...[skyDome.moonA, skyDome.moonB].flatMap((m) => [m.moon, m.glowOuter, m.glowInner, m.aura])])
      if (item) item.visible = !overseas;
    setTerrainVisible(!overseas);
    if (overseas) {
      camera.far = 4600;
      camera.near = 0.1;
      camera.updateProjectionMatrix();
      scene.background.copy(caladan.world.sky);
      atmosphere.uniforms.atmoParams.value.w = 0; // no desert sun rim under the cloud
    }
  }
  let caladanLoading;
  function loadCaladan(directStart = false) {
    return caladanLoading ??= import("./caladan/caladan-world.js").then(({ createCaladanWorld }) => {
      caladan.world = createCaladanWorld({ scene, renderer, mobile, flight, directStart, mp });
    }).catch(error => {
      caladanLoading = null;
      throw error;
    });
  }

  async function visitCaladan(at) {
    await loadCaladan(true);
    const spot = caladan.world.toWorld(at === "hideout" ? caladan.world.cove.start : caladan.world.harbour.arrival);
    foldGlider();
    climbing.reset();
    player.position.set(spot.x, caladanFooting(spot.x, spot.z, spot.y) + CONFIG.playerStandHeight, spot.z);
    player.userData.velocity.set(0, 0, 0);
    player.userData.grounded = true;
    player.rotation.y = at === "hideout" ? 0 : Math.PI;
    camera.rotation.set(-0.12, at === "hideout" ? Math.PI : 0, 0, "YXZ");
    syncMobileLookFromCamera();
    state.spawnProtectionTimer = 0;
    updateCameraRig(1);
  }

  function sync() {
    const overseas = Boolean(caladan.world) && onCaladan(player.position.x, player.position.z);
    if (caladan.world && overseas !== caladan.world.active) setPlanet(overseas);
    return overseas;
  }

  // The sea needs its mirror pass before rendering with Caladan's own grading.
  function renderCaladan(delta, view) {
    if (!caladan.world?.active) return false;
    caladan.world.update(delta, view);
    caladan.world.reflect(view);
    renderer.render(scene, view);
    return true;
  }

  return {
    loadCaladan, visitCaladan, sync, renderCaladan,
    get wind() { return caladan.world.wind; },
    get zone() {
      const y = player.position.y;
      return y > 950 ? "CALADAN ORBIT" : y > 450 ? "CALADAN · STRATOSPHERE" : "CALADAN";
    },
  };
}
