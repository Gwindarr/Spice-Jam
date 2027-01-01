import * as THREE from "three";
import { bindAtmosphere } from "../../effects/fx.js";
import "../../../shared/city-kit.js";
import "../../../shared/arrakeen.js";

function createCityMaterial(baseY) {
  const bounce = { value: 0 }; // daylight reflected between the walls, so shade is not black
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    bindAtmosphere(shader);
    shader.uniforms.uCityBase = { value: baseY };
    shader.uniforms.uBounce = bounce;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aWear;\nvarying float vWear;\nvarying vec3 vCityW;\nvarying vec3 vCityN;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWear = aWear;\nvCityW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvCityN = objectNormal;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
uniform float uCityBase; uniform float uBounce; varying float vWear; varying vec3 vCityW; varying vec3 vCityN;
float cHash(vec3 p){p=fract(p*0.3183099+vec3(0.1,0.2,0.3));p*=17.0;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float cNoise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.0-2.0*f);
return mix(mix(mix(cHash(i),cHash(i+vec3(1,0,0)),f.x),mix(cHash(i+vec3(0,1,0)),cHash(i+vec3(1,1,0)),f.x),f.y),
mix(mix(cHash(i+vec3(0,0,1)),cHash(i+vec3(1,0,1)),f.x),mix(cHash(i+vec3(0,1,1)),cHash(i+vec3(1,1,1)),f.x),f.y),f.z);}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
{
  vec3 w = vCityW;
  float up = abs(normalize(vCityN).y), high = w.y - uCityBase, far = length(vViewPosition);
  // Old plaster: broad fading, patches worn to the mud brick, and stains running down from the roof.
  float broad = cNoise(w * 0.075), patchy = 0.7 * cNoise(w * vec3(0.12, 0.17, 0.12) + 9.0) + 0.3 * cNoise(w * 0.7);
  float streak = cNoise(vec3(w.x * 0.95, w.y * 0.05, w.z * 0.95));
  vec3 c = diffuseColor.rgb * (0.8 + 0.36 * broad);
  c = mix(c, c * vec3(0.68, 0.58, 0.5), smoothstep(0.56, 0.8, patchy) * 0.5);
  c *= 1.0 - 0.3 * smoothstep(0.52, 0.86, streak) * (1.0 - up);
  float near = 1.0 - smoothstep(18.0, 95.0, far);
  c *= 1.0 + near * (0.24 * (cNoise(w * 2.3) - 0.5) + 0.3 * (cNoise(w * 9.0) - 0.5));
  float course = abs(fract(w.y / 1.9 + 0.04 * patchy) - 0.5);
  c *= 1.0 - near * 0.2 * smoothstep(0.46, 0.5, course) * (1.0 - up);
  // Sand lies on every ledge and is blown up against the foot of each wall.
  float drift = max(smoothstep(0.7, 0.95, up) * (0.35 + 0.5 * cNoise(w * 0.21)),
    (1.0 - smoothstep(0.0, 4.5, high + 3.0 * (cNoise(w * 0.3) - 0.5))) * 0.55);
  c = mix(c, vec3(0.55, 0.31, 0.15), drift * 0.7);
  c *= mix(0.68, 1.0, smoothstep(-0.5, 5.0, high));
  diffuseColor.rgb = mix(diffuseColor.rgb * (0.86 + 0.28 * patchy), c, vWear);
}`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
  // Cloth lets some of the sun through, so it glows more than a wall does.
  totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.8, 0.6) * uBounce * mix(1.7, 1.0, step(0.05, vWear));`);
  };
  material.userData.bounce = bounce;
  material.customProgramCacheKey = () => "spice-city-v1";
  return material;
}

function createGlowMaterial() {
  const material = new THREE.MeshStandardMaterial({ color: 0x2a1c12, roughness: 0.6, emissive: 0xffa04a, emissiveIntensity: 0 });
  material.onBeforeCompile = bindAtmosphere;
  return material;
}

export function buildArrakeen(site, { shadows = true } = {}) {
  const kit = createCityKit(THREE);
  layoutArrakeen(kit, GameWorld);
  const glow = createGlowMaterial(), stone = createCityMaterial(site.y);
  const paving = createCityMaterial(site.y);
  Object.assign(paving, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const built = kit.finish(new THREE.Vector3(site.x, site.y, site.z), { stone, paving, glow }, { shadows });
  built.group.name = "Arrakeen";
  return {
    ...built,
    // Lamps and windows come on as the sun goes down.
    update(sunlight) {
      stone.userData.bounce.value = paving.userData.bounce.value = 0.2 * THREE.MathUtils.smoothstep(sunlight, 0.2, 3.2);
      glow.emissiveIntensity = 0.12 + 2.3 * (1 - THREE.MathUtils.smoothstep(sunlight, 0.3, 1.8));
    },
  };
}
