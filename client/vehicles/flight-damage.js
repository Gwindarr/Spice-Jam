import * as THREE from "three";
import { aircraft } from "./aircraft.js";

// The two engine pods in each model's local coordinates, before hull tilt.
const exhaust = {
  raptor: [1.9, 0.18, -3.85],
  dragonfly: [0.62, 0.15, -1.42],
  lighter: [0.92, 0.68, -5.75],
};

export function damageStage(health, type = "raptor") {
  const fraction = health / aircraft[type].health;
  if (!(fraction > 0) || fraction > 0.75) return 0;
  return fraction > 0.5 ? 1 : fraction > 0.25 ? 2 : 3;
}

// One instanced draw for smoke, sparks and flame. Keep the particles in
// world space so a bank leaves a curved wake instead of swinging the trail.
const capacity = 384;
function makePlume(scene, type) {
  const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry());
  const attribute = () =>
    new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const centre = attribute(),
    shape = attribute();
  geometry.setAttribute("centre", centre);
  geometry.setAttribute("shape", shape);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      attribute vec4 centre, shape;
      varying vec2 local;
      varying vec4 plume;
      varying float seed;
      void main(){
        vec4 eye = viewMatrix * vec4(centre.xyz,1.);
        float age=shape.x, kind=shape.y;
        // Near-camera fade keeps the chase view clear in a dive.
        float fade=smoothstep(centre.w,4.*centre.w,-eye.z);
        seed=shape.z;
        float r=kind>1.5?seed*.09:seed+age*1.8;
        local=mat2(cos(r),-sin(r),sin(r),cos(r))*position.xy*2.;
        plume=vec4(age,kind,shape.w,fade);
        eye.xy += position.xy * centre.w;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader: `
      varying vec2 local;
      varying vec4 plume;
      varying float seed;
      void main(){
        float age=plume.x, kind=plume.y, stage=plume.z;
        vec2 p=local;
        float swirl=sin(8.*p.y+age*5.)*cos(p.x*7.-age*3.);
        float r=length(p)+.11*swirl+.055*sin(13.*p.x+seed)*sin(14.*p.y+seed);
        float alpha=(1.-smoothstep(.12,.95,r))*plume.w;
        vec3 color;
        if(kind<.5){
          color = mix(vec3(.16,.165,.17),vec3(.018,.015,.014),smoothstep(1.,2.3,stage));
          color *= .85+.4*p.y+.3*sin(7.*p.y+8.*p.x);
          alpha *= (.19+.13*stage)*pow(1.-age,1.45);
        } else if(kind<1.5){
          alpha *= (1.-age)*(1.-smoothstep(.03,.22,abs(p.x)));
          color=vec3(1.,.66-.5*age,.075);
        } else {
          p.x += .105*sin(p.y*6.+seed+age*9.);
          float flame=length(vec2(p.x*(1.65+.64*p.y),p.y))+.18*swirl;
          color=mix(vec3(1.,.035,.001),vec3(1.,.89,.33),1.-smoothstep(.03,.98,flame+age));
          alpha *= (1.-smoothstep(.42,.89,flame))*(1.-smoothstep(.1,1.,age));
        }
        gl_FragColor=vec4(color,alpha);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = type + " engine damage";
  mesh.frustumCulled = false;
  mesh.visible = false;
  scene.add(mesh);
  return { mesh, centre, shape };
}

export function createDamageTrail(scene, model, type) {
  const [x, y, z] = exhaust[type];
  const scale = model.group.scale.x;
  const source = new THREE.Vector3(),
    aft = new THREE.Vector3();
  const previous = [new THREE.Vector3(), new THREE.Vector3()];
  const travel = new THREE.Vector3();
  let plume,
    particles,
    index = 0,
    elapsed = 0;
  const random = () => Math.random() - 0.5;
  function emit(side, frame, kind, stage, dt) {
    const p = particles[index];
    index = (index + 1) % capacity;
    const spark = kind === 1,
      flame = kind === 2;
    p.kind = kind;
    p.age = 0;
    p.life = (spark ? 0.49 : flame ? 0.33 : 1.4) * (1 + random() * 0.6);
    p.spin = random() * 6.28;
    p.position.lerpVectors(previous[side], source, frame);
    const spread = scale * (spark ? 17 : flame ? 3.6 : 1.8);
    p.velocity.set(random() * spread, scale * (spark ? 5 : flame ? 6 : 3.8) + random() * spread, random() * spread);
    p.velocity.addScaledVector(aft, (spark ? 10 : 3) * scale);
    // Hot gas inherits most of the engine speed. Smoke drifts away.
    p.velocity.addScaledVector(travel, (flame ? 0.8 : spark ? 0.5 : 0.08) / dt);
    p.size = scale * (spark ? 0.56 : flame ? 1.8 : 1.7 + 0.3 * stage) * (1 + random() * 0.6);
  }

  return function update(dt, health) {
    const stage = damageStage(health, type);
    if (!stage || !model.group.visible) {
      if (plume) plume.mesh.visible = false;
      return;
    }
    if (!plume) {
      plume = makePlume(scene, type);
      particles = Array.from({ length: capacity }, () => ({
        life: 0,
        age: 0,
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
      }));
    }
    if (dt <= 0) return;
    const { mesh, centre, shape } = plume;
    const body = model.body;
    body.updateWorldMatrix(true, false);
    aft.set(0, 0, -1).transformDirection(body.matrixWorld);
    if (!mesh.visible) {
      for (const p of particles) p.life = 0;
      elapsed = 0;
    }
    const interval = 1 / (12 + stage * 7);
    elapsed += dt;
    const count = Math.floor(elapsed / interval);
    elapsed -= count * interval;
    for (let side = 0; side < (stage === 3 ? 2 : 1); side++) {
      source.set(side ? x : -x, y, z).applyMatrix4(body.matrixWorld);
      const gap = source.distanceTo(previous[side]);
      if (!mesh.visible || gap > scale * 12) previous[side].copy(source);
      travel.subVectors(source, previous[side]);
      const n = Math.max(count, Math.floor(travel.length() / (0.62 * scale)));
      for (let k = 1; k <= n; k++) emit(side, k / n, 0, stage, dt);
      if (stage === 3) for (let k = 1; k <= count; k++) emit(side, k / count, 2, stage, dt);
      if (stage >= 2 && Math.random() < dt * 8) {
        for (let k = 0; k < 6; k++) emit(side, 1, 1, stage, dt);
      }
      previous[side].copy(source);
    }
    mesh.visible = true;
    // Draw the short bright particles over the longer smoke trail.
    let live = 0,
      hot = 0;
    for (const p of particles) if (p.age < p.life && p.kind === 0) hot++;
    for (const p of particles) {
      if (p.age >= p.life) continue;
      p.age += dt;
      const t = Math.min(1, p.age / p.life);
      if (p.kind === 1) p.velocity.y -= dt * 18;
      p.position.addScaledVector(p.velocity, dt);
      const size = p.size * (p.kind === 0 ? 0.65 + 2.2 * t : p.kind === 1 ? 1 : 1.2 - 0.6 * t);
      const slot = p.kind === 0 ? live++ : hot++;
      centre.setXYZW(slot, p.position.x, p.position.y, p.position.z, size);
      shape.setXYZW(slot, t, p.kind, p.spin, stage);
    }
    mesh.geometry.instanceCount = hot;
    centre.needsUpdate = shape.needsUpdate = true;
  };
}
