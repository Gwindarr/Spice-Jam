// Ocean, cloud deck and reflections for Caladan. The mirrored camera only sees
// geometry above the mean waterline. The sea itself never enters that pass.
import * as THREE from "three";

export const noise = `
  float hash(vec2 p) {
    vec3 a = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
    a += dot(a, a.yzx + 33.33);
    return fract((a.x + a.y) * a.z);
  }
  float n(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f*f*(3.0-2.0*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x),
               mix(hash(i+vec2(0,1)), hash(i+1.0), f.x), f.y);
  }
  float fbm(vec2 p) {
    mat2 m = mat2(1.65, 1.26, -1.26, 1.65);
    float sum = 0., a = .52;
    for (int i=0; i<5; i++) {
      sum += n(p)*a; p = m*p + 8.2; a *= .5;
    }
    return sum;
  }
`;

export function createSea(scene, light, shore, mobile) {
  const clock = { value: 0 },
    storm = { value: 0 },
    flash = { value: 0 };
  const uniforms = { clock, storm, flash, sunDir: { value: light } };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(3400, 40, 24),
    new THREE.ShaderMaterial({
      uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
      varying vec3 ray;
      void main() {
        ray = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
      fragmentShader:
        noise +
        `
      varying vec3 ray;
      uniform vec3 sunDir;
      uniform float clock, storm, flash;
      void main() {
        vec3 v = normalize(ray);
        float h = max(0., v.y), s = max(0.,dot(v,sunDir));
        vec3 horizon = mix(vec3(.35,.61,.88),vec3(1.46,.66,.32),pow(s,10.));
        vec3 col = mix(horizon, vec3(.024,.126,.37), 1.-exp(-h*5.4));
        float day = 1.-storm*.91;
        col = mix(vec3(.08,.14,.20),col,day);
        vec2 p = v.xz * 1.65 / (h+.052) + vec2(clock*.009,0.);
        float mass = fbm(p);
        float clouds = smoothstep(.36-storm*.17,.68, mass);
        float lit = smoothstep(.0,.25, mass - fbm(p-sunDir.xz*.19)+.08);
        vec3 base = mix(vec3(.13,.21,.36),vec3(.51,.30,.23),pow(s,5.));
        vec3 cloud = mix(base,vec3(1.,.98,.91)+vec3(1.3,.76,.35)*pow(s,6.),lit);
        col = mix(col,cloud*day+flash,clouds*smoothstep(.008,.12,h));
        col += vec3(1.,.47,.13)*day*day*(.25*pow(s,18.) + 1.32*pow(s,164.) + 9.*smoothstep(.99977,.99983,s));
        col += flash*.24;
        if(cameraPosition.y<0. && v.y<.01) col=vec3(.009,.078,.15);
        gl_FragColor = vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    })
  );
  sky.renderOrder = -10;
  scene.add(sky);

  // Keep the dense part of the grid over the islands and stretch the last
  // few rows out to the horizon. Shoal data is sampled only once.
  const segments = mobile ? 200 : 336;
  const grid = new THREE.PlaneGeometry(2, 2, segments, segments);
  grid.rotateX(-Math.PI / 2);
  const pos = grid.attributes.position;
  const bottom = new Float32Array(pos.count);
  const extent = (v) => v * 770 + Math.sign(v) * 2400 * Math.pow(Math.abs(v), 17);
  for (let i = 0; i < pos.count; i++) {
    const x = extent(pos.getX(i)),
      z = extent(pos.getZ(i));
    pos.setXYZ(i, x, 0, z);
    bottom[i] = Math.min(6, shore(x, z));
  }
  grid.setAttribute("bottom", new THREE.BufferAttribute(bottom, 1));
  const mirror = new THREE.PerspectiveCamera();
  const reflection = new THREE.WebGLRenderTarget(mobile ? 384 : 768, mobile ? 224 : 448);
  const projection = new THREE.Matrix4();
  const water = new THREE.Mesh(
    grid,
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { ...uniforms, reflected: { value: reflection.texture }, projection: { value: projection } },
      vertexShader: `
      uniform float clock, storm;
      uniform mat4 projection;
      attribute float bottom;
      varying vec4 mirrorUv;
      varying float depth;
      varying vec3 world, waveNormal;
      void wave(vec2 d, float k, float a, inout vec3 p, inout vec2 slope) {
        float phase = k * dot(d, position.xz) - clock * sqrt(9.81*k);
        p.y += a*sin(phase);
        slope += d * (a*k*cos(phase));
      }
      void main(){
        vec3 p = position;
        vec2 slope = vec2(0.);
        float scale = (1.+storm*.9)*(.45+.55*smoothstep(0.,14.,-bottom));
        wave(vec2(.8,-.6), .105, .77*scale, p,slope);
        wave(vec2(.98,.2), .22, .32*scale, p,slope);
        wave(vec2(-.28,-.96), .39, .13*scale, p,slope);
        waveNormal = vec3(-slope.x,1.,-slope.y);
        depth = p.y-bottom;
        world = p;
        mirrorUv = projection * vec4(position,1.);
        gl_Position = projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
      fragmentShader:
        noise +
        `
      uniform float clock, storm, flash;
      uniform vec3 sunDir;
      uniform sampler2D reflected;
      varying vec4 mirrorUv;
      varying float depth;
      varying vec3 world, waveNormal;
      vec2 ripple(vec2 p) {
        return vec2(n(p), n(p+45.))-.5;
      }
      void main(){
        vec2 p = world.xz;
        float dist = length(world-cameraPosition);
        vec3 eye = normalize(cameraPosition-world);
        vec2 flow = vec2(clock*.59,-clock*.37);
        vec2 slope = ripple(p*vec2(.62,1.32)+flow)*.105
                   + ripple(p*vec2(1.6,3.8)-flow*1.35)*.076
                   + ripple(p*vec2(.16,.32)+flow*.56)*.11;
        vec3 normal = normalize(waveNormal + vec3(slope.x,0.,slope.y)*(1.+storm));
        float incidence = max(0., dot(normal,eye));
        float shine = pow(max(0., dot(reflect(-sunDir,normal),eye)), 310.);
        float fresnel = .06+.62*pow(1.-incidence,3.8);
        vec2 uv = mirrorUv.xy / max(.01,mirrorUv.w)*.5+.5 + normal.xz*vec2(.09,.24);
        vec3 sky = texture2D(reflected,clamp(uv,.003,.997)).rgb;
        float shallow = 1.-smoothstep(1.,36.,depth+3.*n(p*.09));
        vec3 col = mix(vec3(.003,.047,.14),vec3(.007,.37,.335),shallow);
        col = mix(col,sky*vec3(.58,.79,.98),fresnel);
        col += vec3(1.,.71,.39)*shine*3.5*(1.-storm);
        float froth = n(p*.92+flow)*.58 + n(p*.39-flow)*.42;
        float surf = 1.-smoothstep(-.2,6.,depth + froth*7.-4.);
        float crest = smoothstep(.76,1.,froth)*smoothstep(.45,1.1,world.y);
        col = mix(col, vec3(.83,.95,1.),min(.92,surf+.81*crest));
        col *= 1.-storm*.51;
        col += flash*.17;
        col = mix(col,vec3(.47,.64,.72)*(1.-storm*.72),smoothstep(390.,1850.,dist));
        if (cameraPosition.y < 0.) {
          col = mix(vec3(.01,.09,.155),vec3(.19,.72,.73),smoothstep(.12,.9,-dot(eye,normal)));
          col += pow(max(0., dot(-eye,normalize(vec3(-.35,.85,-.34)))+slope.x*.3),29.)*.7;
          col = mix(col,vec3(.008,.088,.15),smoothstep(25.,160.,dist));
        }
        gl_FragColor=vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    })
  );
  scene.add(water);

  const look = new THREE.Vector3();
  const clip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.15)];
  function reflect(renderer, camera, time, weather, lightning) {
    clock.value = time;
    storm.value = weather;
    flash.value = lightning;
    sky.position.copy(camera.position);
    if (camera.position.y < 0) return;
    mirror.copy(camera, false);
    mirror.position.y *= -1;
    camera.getWorldDirection(look);
    look.y *= -1;
    mirror.up.set(0, -1, 0);
    mirror.lookAt(look.add(mirror.position));
    mirror.updateMatrixWorld();
    projection.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);
    const target = renderer.getRenderTarget(),
      planes = renderer.clippingPlanes;
    const shadows = renderer.shadowMap.enabled;
    try {
      water.visible = false;
      sky.position.copy(mirror.position);
      renderer.shadowMap.enabled = false;
      renderer.clippingPlanes = clip;
      renderer.setRenderTarget(reflection);
      renderer.render(scene, mirror);
    } finally {
      renderer.setRenderTarget(target);
      renderer.clippingPlanes = planes;
      renderer.shadowMap.enabled = shadows;
      sky.position.copy(camera.position);
      water.visible = true;
    }
  }
  return { reflect };
}
