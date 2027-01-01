import * as THREE from "three";

// The shared renderer adds a sand-coloured rim to standard materials.
// Caladan's local models reflect the overcast sky along their edges instead.
export function reflectOvercast(group) {
  group.traverse((obj) => {
    if (obj.material?.isMeshStandardMaterial) obj.material.onBeforeCompile = skyRim;
  });
}

function skyRim(shader) {
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <opaque_fragment>",
    `
    float rim = pow(1.-abs(dot(normalize(vViewPosition),normal)),2.5);
    vec3 skyNormal = (vec4(normal,0.)*viewMatrix).xyz;
    float skylight = .58+.42*skyNormal.y;
    outgoingLight += vec3(.07,.098,.124)*skylight*(.065+.16*metalnessFactor+.58*rim);
    #include <opaque_fragment>`
  );
}

// A shared reflection for each horizontal plane. The coast uses the sea's
// existing reflection, the elevated apron has its own view of the castle.
export function wetGround(level = 0) {
  const map = { value: null },
    projection = { value: new THREE.Matrix4() };
  const apron = level > 0;
  function apply(shader, position) {
    shader.uniforms.wetMap = map;
    shader.uniforms.wetProjection = projection;
    shader.fragmentShader =
      "uniform sampler2D wetMap; uniform mat4 wetProjection;\n" +
      shader.fragmentShader
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
          vec3 surfacePoint = ${position};
          vec3 face = normalize(cross(dFdx(surfacePoint),dFdy(surfacePoint)));
          float flatness = smoothstep(.966,.999,face.y);
          float lowGround = ${apron ? "1.-smoothstep(.03,.1,abs(surfacePoint.y-" + level.toFixed(2) + "))" : "smoothstep(.35,1.5,surfacePoint.y)*(1.-smoothstep(5.,10.,surfacePoint.y))"};
          vec2 wetUv = surfacePoint.xz*vec2(.29,.42);
          float patches = n(wetUv)*.62 + n(wetUv*2.8)*.26 + n(wetUv*9.)*.12;
          float puddle = lowGround*flatness*smoothstep(.576,.62,patches);
          roughnessFactor = mix(roughnessFactor,.85,lowGround*flatness);
          roughnessFactor = mix(roughnessFactor,.05,puddle);
        `
        )
        .replace(
          "#include <opaque_fragment>",
          `
          if (puddle>.001) {
            outgoingLight -= reflectedLight.directSpecular*.88*puddle;
            vec4 clipPoint = wetProjection * vec4(surfacePoint,1.);
            vec2 uv = .5+.5*clipPoint.xy/max(.001,clipPoint.w);
            uv += .004*vec2(n(wetUv*13.),n(wetUv*20.))-.002;
            vec3 reflection = texture2D(wetMap,clamp(uv,.002,.998)).rgb;
            float grazing = 1.-abs(normalize(cameraPosition-surfacePoint).y);
            outgoingLight = mix(outgoingLight,reflection*vec3(.77,.84,.89),
              puddle*(.17+.71*pow(grazing,3.)));
          }
          #include <opaque_fragment>`
        );
  }
  return { level, map, projection, apply };
}
