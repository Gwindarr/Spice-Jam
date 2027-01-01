import { Vector4 } from "three";

// Two vectors per approaching worm. Keep inactive worms out of the vertex loop.
const capacity = 16;
const count = { value: 0 };
const wakes = { value: Array.from({ length: capacity * 2 }, () => new Vector4()) };
export const wakeUniforms = { uWakeCount: count, uWakes: wakes };

export function beginWakes() {
  count.value = 0;
}

export function updateWake(record, source, approaching, dt) {
  const { position, velocity } = source;
  const speed = Math.hypot(velocity.x, velocity.z);
  const wake = record.wake ??= { strength: 0, x: 0, z: 0, dx: 0, dz: 1, phase: 0 };
  if (approaching && speed > .5) {
    // Ease between server positions. Grow from flat sand on first contact.
    const ease = wake.strength ? 1 - Math.exp(-14 * dt) : 1;
    wake.x += (position.x - wake.x) * ease;
    wake.z += (position.z - wake.z) * ease;
    wake.dx = velocity.x / speed;
    wake.dz = velocity.z / speed;
    wake.strength = Math.min(1, wake.strength + dt * .65);
  } else {
    wake.strength = Math.max(0, wake.strength - dt * 1.6);
  }
  if (!wake.strength || count.value >= capacity) return;
  wake.phase = (wake.phase + dt * 3) % (Math.PI * 2);
  const i = count.value++ * 2;
  wakes.value[i].set(wake.x, wake.z, wake.dx, wake.dz);
  wakes.value[i + 1].set(record.body.radius, wake.strength, wake.phase, 0);
}

// Displace the existing sand tiles and tilt their normals along the same slope.
// The swell travels behind the head and tapers to zero on exposed rock.
export const wakeShader = `
  uniform int uWakeCount;
  uniform vec4 uWakes[${capacity * 2}];
  vec3 wormSwell(vec2 pos, float rock) {
    vec3 swell = vec3(0.);
    for (int i = 0; i < uWakeCount; i++) {
      vec4 path = uWakes[2*i];
      vec3 shape = uWakes[2*i+1].xyz;
      vec2 rel = (pos - path.xy) / shape.x;
      vec2 side = vec2(-path.w, path.z);
      float x = dot(rel, side);
      float z = dot(rel, path.zw) + 1.2;
      float edge = 1. - x*x*.36 - z*z*.1;
      if (edge <= 0.) continue;
      float phase = 4.*z + shape.z;
      float crest = .105 + .045*cos(phase);
      float scale = shape.y * (1. - smoothstep(.04, .45, rock));
      swell.x += scale * shape.x * edge*edge * crest;
      swell.yz += scale * edge * (-1.44*x*crest*side
        + (-.4*z*crest - .18*edge*sin(phase))*path.zw);
    }
    return swell;
  }
`;
