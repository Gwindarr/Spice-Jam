import * as THREE from "three";

// The field follows the fuselage, leaving the wing strokes visible through it.
// Share one sphere across every aircraft, and only allocate materials on use.
const surface = new THREE.SphereGeometry(1, 40, 24);

function createField(craft) {
  const field = new THREE.Mesh(surface, new THREE.ShaderMaterial({
    uniforms: { pulse: { value: 0 }, charge: { value: 1 }, time: { value: 0 } },
    transparent: true, depthWrite: false,
    vertexShader: `
      varying vec3 local;
      varying float rim;
      void main() {
        local = position;
        vec4 eye = modelViewMatrix * vec4(position, 1.);
        rim = 1. - max(0., dot(normalize(normalMatrix * normal), normalize(-eye.xyz)));
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: `
      varying vec3 local;
      varying float rim;
      uniform float pulse, charge, time;
      void main() {
        float sweep = sin(local.y * 68. - time * 3.);
        float wave = abs(local.z - (1. - pulse * 2.));
        float arc = 1. - smoothstep(.015, .14, wave);
        vec3 tint = mix(vec3(1.,.22,.04), vec3(.035,.63,1.), smoothstep(.05,.24,charge));
        float light = .055 + .62 * pow(rim,2.4) + .02 * sweep;
        light += pulse * (.25 + arc * .55 + .14 * sweep);
        gl_FragColor = vec4(mix(tint, vec3(1.), pulse * arc), min(.9, light));
        #include <colorspace_fragment>
      }`,
  }));
  field.name = "Holtzman field";
  if (craft.modelType === "lighter") field.scale.set(6.4, 3.2, 6.3);
  else field.scale.set(...ThopterHitboxes.field);
  field.renderOrder = 2;
  craft.model.group.add(field);
  return field;
}

export function updateVehicleShield(craft, dt) {
  const s = craft.shield;
  const hit = s.hits > (craft.seenHits ?? s.hits);
  craft.seenHits = s.hits;
  if (!craft.field && !s.active && !hit) return;
  const field = craft.field ??= createField(craft);
  const u = field.material.uniforms;
  u.pulse.value = hit ? 1 : Math.max(0, u.pulse.value - dt * 3.3);
  u.time.value += dt;
  u.charge.value = s.charge;
  field.visible = s.active || u.pulse.value > 0;
}
