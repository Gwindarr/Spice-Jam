import * as THREE from "three";
import { noise } from "./caladan-sea.js";
import { mulberry32 } from "../seed.js";

// Each bank is a depth-tested billboard at a real point on the shoreline.
// Draw all the nearby wisps in one pass, fading them before the camera
// reaches them so a low run through a channel never whites out.
export function addShoreMist(scene, islands, profile, land, clock) {
  const random = mulberry32(0x5ea0);
  const banks = [];
  for (const i of islands) {
    const count = Math.ceil(Math.max(i.w, i.d) / 70);
    for (let j = 0; j < count; j++) {
      const angle = ((j + random()) * Math.PI * 2) / count;
      const dx = i.w * Math.cos(angle),
        dz = i.d * Math.sin(angle);
      // Find the waterline along this radial, then move slightly offshore.
      let start = 0.6,
        end = 1.4;
      for (let k = 0; k < 6; k++) {
        const mid = (start + end) / 2;
        if (profile(i, i.x + dx * mid, i.z + dz * mid) > 0) start = mid;
        else end = mid;
      }
      const r = end + 9 / Math.hypot(dx, dz);
      const x = i.x + dx * r,
        z = i.z + dz * r;
      if (land(x, z) > 0) continue;
      banks.push([x, 4 + random() * 4, z, 66 + random() * 93, 15 + random() * 19]);
    }
  }
  const mist = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(),
    new THREE.ShaderMaterial({
      uniforms: { clock },
      transparent: true,
      depthWrite: false,
      vertexShader: `
      uniform float clock;
      varying vec2 coord;
      varying float opacity, phase;
      void main() {
        vec3 center = instanceMatrix[3].xyz;
        phase = dot(center.xz,vec2(.19,.37));
        center.x += 14.*sin(clock*.13 + phase);
        center.y += 1.5*sin(clock*.37 + phase);
        vec4 mv = modelViewMatrix * vec4(center,1.);
        float d = length(mv.xyz);
        opacity = smoothstep(24.,76.,d) * (1.-smoothstep(300.,540.,d));
        if (opacity<=0.) { gl_Position=vec4(2.,2.,2.,1.); return; }
        mv.xy += position.xy*vec2(instanceMatrix[0].x,instanceMatrix[1].y);
        coord = uv*2.-1.;
        gl_Position = projectionMatrix * mv;
      }`,
      fragmentShader:
        noise +
        `
      uniform float clock;
      varying vec2 coord;
      varying float opacity, phase;
      void main() {
        float feather = max(0.,1.-dot(coord,coord));
        float vapour = fbm(coord*vec2(3.6,1.4)+vec2(phase-clock*.115,clock*.04));
        float alpha = feather*feather * smoothstep(.22,.78,vapour);
        gl_FragColor = vec4(.38,.46,.51,alpha*opacity*.52);
        #include <colorspace_fragment>
      }`,
    }),
    banks.length
  );
  const matrix = new THREE.Matrix4();
  banks.forEach(([x, y, z, w, h], i) => mist.setMatrixAt(i, matrix.makeScale(w, h, 1).setPosition(x, y, z)));
  mist.frustumCulled = false;
  scene.add(mist);
  return mist;
}

// Give each lamp a small, soft halo without adding hundreds of point lights.
export function addLampHalos(scene, lights) {
  const halos = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
      varying vec2 coord;
      varying float fade;
      void main() {
        vec4 p = modelViewMatrix * instanceMatrix[3];
        fade = 1.-smoothstep(240.,730.,length(p.xyz));
        p.z += .19;
        p.xy += position.xy * vec2(instanceMatrix[0].x,instanceMatrix[1].y);
        coord = uv*2.-1.;
        gl_Position = projectionMatrix * p;
      }`,
      fragmentShader: `
      varying vec2 coord;
      varying float fade;
      void main() {
        float halo = pow(max(0.,1.-length(coord)),2.6);
        gl_FragColor = vec4(1.,.23,.023,.38*halo*fade);
        #include <colorspace_fragment>
      }`,
    }),
    lights.length
  );
  const matrix = new THREE.Matrix4();
  lights.forEach(([x, y, z, w, h, d], i) => {
    const width = Math.min(10, 4 + Math.max(w, d) * 1.7);
    halos.setMatrixAt(i, matrix.makeScale(width, 4 + h * 1.6, 1).setPosition(x, y, z));
  });
  scene.add(halos);
}
