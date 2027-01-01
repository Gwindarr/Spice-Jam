// Sample the existing noise lattice in slices. The same strata wrap around
// a cliff, run through gullies and reappear on the opposite bank of the pass.
export const wallMaterial = /* glsl */ `
  float stoneNoise(vec3 p) {
    vec2 offset = vec2(37.0, 17.0);
    vec2 uv = p.xz + floor(p.y) * offset;
    return mix(sandNoise(uv), sandNoise(uv + offset), smoothstep(0.0, 1.0, fract(p.y)));
  }

  // RGB is linear albedo. Alpha carries relief in metres for the lighting pass.
  vec4 wallSurface(vec3 p, float pixel) {
    vec3 q = vec3(0.8 * p.x - 0.6 * p.z, p.y, 0.6 * p.x + 0.8 * p.z);
    float fold = stoneNoise(q / vec3(37.0, 73.0, 37.0)) - 0.5;
    float chips = stoneNoise(q * vec3(0.68, 1.4, 0.68)) - 0.5;
    float grit = 0.0;
    #if SAND_DETAIL > 0
      grit = (stoneNoise(p * 5.4) - 0.5) * (1.0 - smoothstep(0.05, 0.38, pixel));
      grit += (stoneNoise(q * 28.0) - 0.5) * (1.0 - smoothstep(0.01, 0.06, pixel));
    #endif

    // Deep joints cut vertically through the beds. Smaller faults chip
    // their lips and break up the long, otherwise uniform stripes.
    vec3 shifted = p + fold * 8.0 + 0.48 * chips;
    float column = stoneNoise(shifted / vec3(8.0, 42.0, 8.0)) - 0.5;
    float fault = stoneNoise(q / vec3(2.7, 11.0, 2.7)) - 0.5;
    float seam = 1.0 - smoothstep(0.005, 0.095 + pixel * 0.025, abs(column + 0.24 * fault));
    float split = 1.0 - smoothstep(0.0, 0.075, abs(fault + 0.16 * chips));
    float level = p.y + 0.054 * q.x + 6.0 * fold + 1.4 * column + 0.35 * chips;
    float bed = sandNoise(vec2(level / 9.0, 10.0));
    float shelves = sandNoise(vec2(level * 0.62, 55.0)) - 0.5;
    float lamina = (sandNoise(vec2(level * 3.5, 87.0)) - 0.5)
      * (1.0 - smoothstep(0.09, 0.65, pixel));

    vec3 stone = mix(vec3(0.091, 0.078, 0.073), vec3(0.41, 0.27, 0.177),
      smoothstep(0.18, 0.91, bed + 0.59 * fold + 0.28 * shelves + 0.19 * fault));
    stone *= (1.0 - 0.58 * seam) * (1.0 - 0.36 * split);
    stone *= max(0.3, 1.0 + 0.62 * fault + 0.68 * shelves + 0.52 * chips + 0.55 * lamina + 0.6 * grit);
    // Broken plates on exposed ledges. The fractures fade out where
    // the cliff turns vertical and the large joints take over.
    #if SAND_DETAIL > 0
      float ledge = smoothstep(0.50, 0.91, vSandNormal.y) * (1.0 - smoothstep(0.02, 0.075, pixel));
      if (ledge > 0.0) {
        vec2 uv = q.xz * vec2(0.75, 1.3) + q.y * vec2(-0.23, 0.15);
        float crack = cellEdges(uv + 0.11 * chips + 0.027 * grit);
        stone *= 1.0 - ledge * crack * (0.42 + 0.34 * chips);
      }
    #endif

    // At arm's length the 8-bit noise lattice is too coarse for height
    // derivatives of metre-scale faults. Keep only the finer relief there.
    float bump = (1.9 * column + 0.72 * fault - 0.54 * seam - 0.12 * split)
      * smoothstep(0.02, 0.24, pixel) + 0.24 * shelves + 0.055 * lamina + 0.14 * chips;
    return vec4(stone, bump);
  }

  // Project the screen-space height derivatives onto the view-space
  // tangent plane. This also works on nearly vertical faces without UVs.
  vec3 wallNormal(vec3 n, vec3 dx, vec3 dy, vec2 dh) {
    vec3 face = normalize(cross(dx, dy));
    n = normalize(mix(n, face, 0.33));
    vec3 u = cross(dy, n), v = cross(n, dx);
    float det = dot(dx, u);
    vec3 slope = (u * dh.x + v * dh.y) / max(1e-9, abs(det));
    return normalize(n - slope * min(1.0, 1.25 / max(length(slope), 0.001)));
  }
`;
