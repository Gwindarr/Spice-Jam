import { flightInput } from "./flight-motion.js";

// The pilot's frame: flight replaces walking, and wings are loud but leave no footprints.
export function createPilotUpdate({
  flight, player, controls, state, keyState, mobile,
  isPlayerDown, getPlayerSurfaceType, updateNoiseSystem, emitNoiseImpulse,
}) {
  const key = code => keyState[code] ? 1 : 0;
  return function updateFlight(delta) {
    if (isPlayerDown()) {
      if (state.wormPhase === "devour") flight.swallowed();
      else flight.forceExit();
      return;
    }
    const active = controls.isLocked && !state.paused;
    const result = flight.fly(delta, flightInput(key, active, mobile, flight.pilot.armed));
    state.surfaceType = result.airborne ? "air" : getPlayerSurfaceType(player.position.y, 0);
    updateNoiseSystem(delta, { horizSpeed: 0, crouchActive: false, runActive: false });
    if (result.noise > 0) emitNoiseImpulse(result.noise);
  };
}
