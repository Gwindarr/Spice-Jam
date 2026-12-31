import * as THREE from "three";

// Freeze the articulated pose at impact. The heat front and the ash both
// use these same world-space triangles, independent of the respawning actor.
const effects = new Set();
const heatFront = `
  uniform float age;
  float releaseAt(vec3 p) {
    vec3 bend = sin(p.yzx * 6.7 + p.zxy * 4.3);
    vec3 cell = floor((p + bend * .06) * 29.);
    float noise = fract(sin(dot(cell, vec3(27.7, 91.2, 63.1))) * 4375.);
    return .05 + .126 * length(p * vec3(.72, 1., .72)) + .046 * noise + .033 * bend.x;
  }
`;

function silhouette(root, center) {
  const vertices = [];
  const point = new THREE.Vector3();
  const { teamIndicator, spiceCargoMesh, spiceGlowMesh } = root.userData;
  root.updateWorldMatrix(true, true);
  root.traverseVisible(mesh => {
    if (!mesh.isMesh || mesh.material.transparent || mesh === teamIndicator ||
        mesh === spiceCargoMesh || mesh === spiceGlowMesh) return;
    const { index, attributes: { position } } = mesh.geometry;
    for (let i = 0; i < (index || position).count; i++) {
      point.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld).sub(center);
      vertices.push(point.x, point.y, point.z);
    }
  });
  return new THREE.Float32BufferAttribute(vertices, 3);
}

// Sample by area, so large plates shed as much ash as finely tessellated cloth.
function scatter(vertices) {
  const tri = new THREE.Triangle();
  const read = i => {
    tri.a.fromBufferAttribute(vertices, i);
    tri.b.fromBufferAttribute(vertices, i + 1);
    tri.c.fromBufferAttribute(vertices, i + 2);
  };
  let area = 0;
  for (let i = 0; i < vertices.count; i += 3) {
    read(i);
    area += tri.getArea();
  }
  const positions = [], seeds = [];
  const p = new THREE.Vector3();
  let carry = 0;
  for (let i = 0; i < vertices.count && area > 0; i += 3) {
    read(i);
    carry += tri.getArea() * 950 / area;
    while (carry >= 1) {
      const u = Math.sqrt(Math.random()), v = Math.random();
      p.copy(tri.a).multiplyScalar(1 - u).addScaledVector(tri.b, u * (1 - v)).addScaledVector(tri.c, u * v);
      positions.push(p.x, p.y, p.z);
      seeds.push(Math.random(), Math.random(), Math.random());
      carry--;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("seed", new THREE.Float32BufferAttribute(seeds, 3));
  return g;
}

export function burnAway(root, scene) {
  const group = new THREE.Group();
  group.name = "Lasgun afterimage";
  root.getWorldPosition(group.position);
  group.position.y += 2.65;
  const vertices = silhouette(root, group.position);
  root.visible = false;
  if (!vertices.count) return;
  const uniforms = { age: { value: 0 } };
  const skin = new THREE.Mesh(new THREE.BufferGeometry().setAttribute("position", vertices),
    new THREE.ShaderMaterial({
      uniforms, side: THREE.DoubleSide,
      vertexShader: `
        varying vec3 p;
        void main() {
          p = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
        }`,
      fragmentShader: heatFront + `
        varying vec3 p;
        void main() {
          float left = releaseAt(p) - age;
          if (left < 0.) discard;
          float light = abs(normalize(cross(dFdx(p), dFdy(p))).y);
          vec3 coal = vec3(.085,.018,.008) * (.3 + light);
          vec3 edge = mix(vec3(2.,.28,.018), vec3(3.,2.1,1.2), 1.-smoothstep(.0,.055,left));
          vec3 c = mix(edge, coal, smoothstep(.05,.155,left));
          c = mix(vec3(1.45,2.6,3.4), c, smoothstep(.02,.115,age));
          gl_FragColor = vec4(c, 1.);
          #include <colorspace_fragment>
        }`,
    }));
  const ash = new THREE.Points(scatter(vertices), new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: heatFront + `
      attribute vec3 seed;
      varying vec2 grain;
      varying vec4 tint;
      void main() {
        float t = age - releaseAt(position);
        float life = max(0., t) / (.42 + seed.x * .85);
        float f = 1. - exp(-3. * max(0., t));
        vec3 p = position + (seed - .5) * vec3(2.9,1.9,2.4) * f;
        p += vec3(3.7, 1.1 + seed.z * 1.5, 1.45) * max(0., t) * f;
        vec4 eye = modelViewMatrix * vec4(p, 1.);
        gl_Position = projectionMatrix * eye;
        grain = vec2(seed.x, life);
        gl_PointSize = clamp((27. + seed.y * 84.) * (1. + life * 1.65) / max(1.,-eye.z), 1.6, 34.);
        vec3 spark = mix(vec3(2.,.22,.01),vec3(2.,1.7,.75),1.-smoothstep(.0,.15,life));
        vec3 c = mix(spark,vec3(.035,.018,.012),smoothstep(.08,.3+seed.z*.5,life));
        tint = vec4(c, step(0.,t) * (1. - smoothstep(.42,1.,life)));
      }`,
    fragmentShader: `
      varying vec4 tint;
      varying vec2 grain;
      void main() {
        vec2 uv = gl_PointCoord - .5;
        vec2 axis = normalize(vec2(.7, .15 + grain.x));
        float r = length(vec2(dot(uv,axis),dot(uv,vec2(-axis.y,axis.x))*2.7));
        float spark = (1. - smoothstep(.04,.5,r)) * (1. - smoothstep(.12,.58,grain.y));
        float smoke = (1. - smoothstep(.0,.5,length(uv))) * smoothstep(.15,.48,grain.y) * .32;
        gl_FragColor = vec4(tint.rgb, tint.a * (spark + smoke));
        #include <colorspace_fragment>
      }`,
  }));
  ash.frustumCulled = false;
  group.add(skin, ash);
  scene.add(group);
  effects.add({ group, skin, age: uniforms.age });
}

export function updateLasgunDeaths(dt) {
  for (const fx of effects) {
    fx.age.value += dt;
    fx.skin.visible = fx.age.value < .65;
    if (fx.age.value < 1.95) continue;
    fx.group.removeFromParent();
    for (const part of fx.group.children) {
      part.geometry.dispose();
      part.material.dispose();
    }
    effects.delete(fx);
  }
}
