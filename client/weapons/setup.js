// Combat startup: hands each weapon system what it needs, then builds the
// training targets and the weapon controller.
import { configureBlast } from "../blast.js";
import { configureShield } from "../shield.js";
import { configureTargets, createTrainingDummy, setTrainingTargets } from "../targets.js";
import { createWeaponController } from "./controller.js";
import { configureKnife } from "./knife.js";
import { configureLasgun } from "./lasgun.js";
import { configureMaula } from "./maula.js";
import { registerTrainingDummy } from "./training-dummies.js";
import { configureTrigger } from "./trigger.js";

const SHIELDED_DUMMY_OFFSETS = [[-16, 3], [-25, 0], [-50, 0], [-80, 0], [-110, 0], [-150, 0], [-200, 0], [-250, 0]];

export function createCombat(dependencies) {
  const {
    atomicFX, audioState, camera, climbing, controls, flight, getWorldCollisionMesh, maxSunIntensity,
    player, raptorWeapons, scene, sfx, spaceSystem, sun, thumper,
  } = dependencies;

  configureTargets({ camera, scene, sfx });
  const trainingDummy = createTrainingDummy();
  registerTrainingDummy(trainingDummy);
  const shieldedDummies = SHIELDED_DUMMY_OFFSETS.map(([offsetX, offsetZ]) => createTrainingDummy({ offsetX, offsetZ, hasShield: true }));
  setTrainingTargets({ shieldedDummies, trainingDummy });

  configureBlast({ flight, player, sfx, shieldedDummies });
  configureShield({ atomicFX, audioState, flight, maxSunIntensity, player, raptorWeapons, sfx, shieldedDummies, sun });
  configureKnife({ camera, controls, flight, player, scene, sfx, shieldedDummies, thumper });
  configureLasgun({ camera, controls, flight, player, sfx, shieldedDummies, thumper });
  configureMaula({ flight, getWorldCollisionMesh, player, scene, sfx, shieldedDummies, thumper });
  configureTrigger({ controls, flight });

  const weaponController = createWeaponController({
    camera, climbing, controls, flight, player, raptorWeapons, sfx, shieldedDummies, spaceSystem,
  });
  return { shieldedDummies, trainingDummy, weaponController };
}
