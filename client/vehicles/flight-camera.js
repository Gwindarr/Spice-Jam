import { MathUtils } from "three";
import { CONFIG } from "../config.js";

// Measured from the skids. Keep the hull below the gunsight in level flight.
export const chaseView = {
  pivot: 2.9,
  lift: 4,
  distance: 30,
  orbit(pitch, space = 0) {
    return MathUtils.lerp(MathUtils.clamp(0.24 - pitch, -0.3, 1.35),
      MathUtils.clamp(0.17 - pitch, -1.2, 1.5), space);
  },
  fov(speed) {
    return CONFIG.cameraFov + 7 * MathUtils.smoothstep(speed, 55, 106);
  },
};
