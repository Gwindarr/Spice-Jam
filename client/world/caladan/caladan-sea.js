// Ocean, cloud deck and reflections for Caladan. The mirrored camera only sees
// geometry above the mean waterline. The sea itself never enters that pass.
import * as THREE from "three";
import { sailingRadius } from "../planets.js";
import { shelteredRadius } from "../../../shared/caladan/coast.js";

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

// Intersect the view ray with a water world. The ship stays in the same
// camera space through ascent, orbit and re-entry. Only the sky changes.
const orbitSky = `
  vec3 orbit(vec3 ray) {
    vec2 cell = vec2(atan(ray.x,ray.z), asin(clamp(ray.y,-1.,1.))) * 245.;
    float star = smoothstep(.989,1.,hash(floor(cell))) * exp(-24.*dot(fract(cell)-.5,fract(cell)-.5));
    float sun = max(0.,dot(ray,sunDir));
    vec3 space = vec3(.0006,.0012,.004) + star*vec3(.85,.92,1.);
    space += vec3(1.,.83,.62) * (.055*pow(sun,24.) + .23*pow(sun,240.) + 5.*smoothstep(.99975,.99989,sun));
    vec3 origin = (cameraPosition + vec3(0.,3450.,130.))/3600.;
    float along = dot(origin,ray);
    float hit = 1. + along*along - dot(origin,origin);
    if (along >= 0.) return space;
    float light = smoothstep(-.3,.65,dot(normalize(origin-ray*along),sunDir));
    vec3 rim = mix(vec3(.02,.13,.37),vec3(.28,.79,1.),light);
    if (hit < 0.) return space + rim * exp(80.*hit);
    vec3 normal = normalize(origin-ray*(along+sqrt(hit)));
    vec2 uv = normal.xz + normal.y*vec2(.18,-.37);
    float h = fbm(uv*6.+17.) + .15*fbm(uv*60.);
    vec3 sea = mix(vec3(.002,.035,.15),vec3(.018,.34,.41),smoothstep(.56,.73,h));
    vec3 land = mix(vec3(.035,.11,.062),vec3(.33,.34,.25),smoothstep(.73,.91,h));
    vec3 col = mix(sea,land,smoothstep(.72,.735,h));
    vec2 wind = uv*vec2(6.,12.) + vec2(clock*.0015,0.);
    wind.y += sin(wind.x*2.)*.35 + fbm(wind)*2.;
    float clouds = smoothstep(.42,.78,fbm(wind) + .18*fbm(wind*10.));
    col = mix(col,vec3(.91,.95,1.),clouds);
    col *= .07 + 1.35*max(0.,dot(normal,sunDir));
    col += vec3(1.,.76,.53)*pow(max(0.,dot(reflect(ray,normal),sunDir)),220.)*(1.-clouds);
    return mix(col,rim,exp(-6.*sqrt(hit)));
  }
`;

// Keep floating craft and their wakes on the same swells as the water mesh.
const swells = [
  [0.8, -0.6, 0.105, 0.77],
  [0.98, 0.2, 0.22, 0.32],
  [-0.28, -0.96, 0.39, 0.13],
];
// Long waves arrive from the north. The inner archipelago shelters the
// harbour and all three patrols. Keep the same phases on the CPU and GPU.
const rollers = [
  [0.28, 0.96, 0.031, 3.75],
  [-0.8, 0.6, 0.048, 1.35],
];
const offshore = sailingRadius - 500;
function sampleWaves(waves, x, z, time) {
  let h = 0;
  for (const [dx, dz, k, a] of waves) h += a * Math.sin(k * (dx * x + dz * z) - time * Math.sqrt(9.81 * k));
  return h;
}
export function swellHeight(x, z, time, weather) {
  if (x * x + z * z <= shelteredRadius * shelteredRadius) return 0;
  const exposure = THREE.MathUtils.smoothstep(Math.hypot(x, z), shelteredRadius, offshore);
  return exposure * (1 + weather * 0.65) * sampleWaves(rollers, x, z, time);
}
export function waveHeight(x, z, time, weather) {
  return sampleWaves(swells, x, z, time) * (1 + weather * 0.9) + swellHeight(x, z, time, weather);
}

export const horizon = 0x5b6b78;
export const cloudDeck = 0x43515c;

// `scene` supplies the fog and receives the sky and water. `view` is what the
// mirror renders, and `originX` is where the islands' x = 0 lies in it: the
// main game places Caladan east of Arrakis in one shared space.
export function createSea(scene, light, island, mobile, radius, view = scene, originX = 0) {
  const clock = { value: 0 },
    storm = { value: 0 },
    flash = { value: 0 };
  const uniforms = {
    clock,
    storm,
    flash,
    sunDir: { value: light },
    horizon: { value: new THREE.Color(horizon) },
    zenith: { value: new THREE.Color(0x26323d) },
    overcast: { value: new THREE.Color(cloudDeck) },
    haze: { value: scene.fog.color },
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(3400, 40, 24),
    new THREE.ShaderMaterial({
      uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: false,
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
      uniform vec3 sunDir, horizon, zenith, overcast, haze;
      uniform float clock, storm, flash;
      ${orbitSky}
      void main() {
        vec3 v = normalize(ray);
        float h = max(0., v.y);
        vec2 p = v.xz * vec2(1.35,2.0)/(h+.08);
        vec2 wind = vec2(-.019,.006)*clock*(1.+storm);
        float bank = fbm(p*.58 + wind);
        float scud = fbm(p*1.9 + 2.4*wind + bank*.85);
        float gap = smoothstep(.26,.76,bank*.72+scud*.28);
        float light = pow(max(0.,dot(v,sunDir)),8.);
        vec3 col = mix(horizon,zenith,1.-exp(-3.5*h));
        col *= mix(1.,.54 + .85*gap + .18*(scud-.5),smoothstep(.01,.19,h));
        col += vec3(.073,.085,.094)*light*(.36+gap);
        col *= 1.-.49*storm;
        col = mix(haze,col,smoothstep(.0,.11,h));
        col += flash*(.12+.48*gap);
        col = mix(col,overcast,smoothstep(460.,680.,cameraPosition.y));
        if (cameraPosition.y > 680.) col = mix(col,orbit(v),smoothstep(680.,1020.,cameraPosition.y));
        gl_FragColor = vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    })
  );
  sky.renderOrder = -10;
  scene.add(sky);

  // Keep the dense grid around the camera even at the far end of a patrol.
  // Shore depth stays in world coordinates as the water mesh moves.
  const span = 2 * (radius + 512);
  const size = mobile ? 1280 : 2048;
  const depths = new Uint8Array(size * size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const h = island.land(((i + 0.5) / size - 0.5) * span, ((j + 0.5) / size - 0.5) * span);
      depths[j * size + i] = THREE.MathUtils.clamp((h + 42) * 5, 0, 240);
    }
  }
  const chart = new THREE.DataTexture(depths, size, size, THREE.RedFormat);
  chart.minFilter = chart.magFilter = THREE.LinearFilter;
  chart.needsUpdate = true;
  const segments = mobile ? 280 : 480;
  const grid = new THREE.PlaneGeometry(2, 2, segments, segments);
  grid.rotateX(-Math.PI / 2);
  const pos = grid.attributes.position;
  const extent = (v) => v * 960 + 1340 * v ** 5 + 2400 * v ** 21;
  for (let i = 0; i < pos.count; i++) {
    const x = extent(pos.getX(i)),
      z = extent(pos.getZ(i));
    pos.setXYZ(i, x, 0, z);
  }
  const mirror = new THREE.PerspectiveCamera();
  const reflection = new THREE.WebGLRenderTarget(mobile ? 384 : 768, mobile ? 224 : 448);
  const { coast, harbour } = island;
  const { paving, pad } = harbour;
  const projection = coast.projection.value;
  const puddleView = new THREE.WebGLRenderTarget(mobile ? 256 : 512, mobile ? 144 : 288);
  const water = new THREE.Mesh(
    grid,
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      toneMapped: false,
      uniforms: {
        ...uniforms,
        deep: { value: new THREE.Color(0x132028) },
        shoal: { value: new THREE.Color(0x1c2d36) },
        density: { value: scene.fog.density },
        reflected: { value: reflection.texture },
        projection: { value: projection },
        chart: { value: chart },
        span: { value: span },
        originX: { value: originX },
      },
      vertexShader: `
      uniform float clock, storm;
      uniform mat4 projection;
      uniform sampler2D chart;
      uniform float span, originX;
      varying vec4 mirrorUv;
      varying float depth;
      varying vec3 world, waveNormal;
      void wave(vec2 d, float k, float a, inout vec3 p, inout vec2 slope) {
        float phase = k * dot(d, p.xz) - clock * sqrt(9.81*k);
        p.y += a*sin(phase);
        slope += d * (a*k*cos(phase));
      }
      void main(){
        vec3 p = (modelMatrix * vec4(position,1.)).xyz;
        p.x -= originX; // waves and depths are in island coordinates
        float bottom=texture2D(chart,p.xz/span+.5).r*51.-42.;
        vec2 slope = vec2(0.);
        float scale = (1.+storm*.9)*(.45+.55*smoothstep(0.,14.,-bottom));
        ${swells.map(([x, z, k, a]) => `wave(vec2(${x},${z}),${k},${a}*scale,p,slope);`).join("\n")}
        scale=(1.+storm*.65)*smoothstep(${shelteredRadius}.0,${offshore}.0,length(p.xz));
        ${rollers.map(([x, z, k, a]) => `wave(vec2(${x},${z}),${k},${a}*scale,p,slope);`).join("\n")}
        waveNormal = vec3(-slope.x,1.,-slope.y);
        depth = p.y-bottom;
        world = p + vec3(originX,0.,0.);
        mirrorUv = projection * vec4(world.x,0.,world.z,1.);
        gl_Position = projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
      fragmentShader:
        noise +
        `
      uniform float clock, storm, flash;
      uniform vec3 sunDir, deep, shoal, haze, overcast;
      uniform float density;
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
        float shine = pow(max(0., dot(reflect(-sunDir,normal),eye)), 145.);
        float fresnel = .07+.61*pow(1.-incidence,3.6);
        vec2 uv = mirrorUv.xy / max(.01,mirrorUv.w)*.5+.5 + normal.xz*vec2(.065,.16);
        vec3 sky = texture2D(reflected,clamp(uv,.003,.997)).rgb;
        float shallow = 1.-smoothstep(1.,36.,depth+3.*n(p*.09));
        vec3 col = mix(deep,shoal,shallow);
        col = mix(col,sky*vec3(.76,.84,.89),fresnel);
        col += vec3(.086,.102,.116)*shine*(1.-storm);
        float froth = n(p*.92+flow)*.58 + n(p*.39-flow)*.42;
        float surf = 1.-smoothstep(.35,4.4,depth + 3.*froth-1.6);
        float crest = smoothstep(.78,1.,froth)*smoothstep(.58,1.3,world.y);
        crest += smoothstep(2.,4.6,world.y)*smoothstep(.54,.94,froth);
        col = mix(col, vec3(.50,.60,.63),min(.78,surf*.73+.48*crest));
        col *= 1.-storm*.36;
        col += flash*.17;
        col = mix(col,haze,1.-exp(-pow(dist*density*.84,2.)));
        col = mix(col,overcast,smoothstep(460.,680.,cameraPosition.y));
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
  const clip = [new THREE.Plane(new THREE.Vector3(0, 1, 0))];
  function mirrorPlane(renderer, camera, plane, buffer) {
    mirror.copy(camera, false);
    mirror.position.y = 2 * plane.level - camera.position.y;
    camera.getWorldDirection(look);
    look.y *= -1;
    mirror.up.set(0, -1, 0);
    mirror.lookAt(look.add(mirror.position));
    mirror.updateMatrixWorld();
    plane.projection.value.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);
    sky.position.copy(mirror.position);
    clip[0].constant = plane === coast ? 0.15 : -plane.level - 0.02;
    renderer.setRenderTarget(buffer);
    renderer.render(view, mirror);
  }
  function reflect(renderer, camera, time, weather, lightning) {
    clock.value = time;
    storm.value = weather;
    flash.value = lightning;
    water.material.uniforms.density.value = scene.fog.density;
    sky.position.copy(camera.position);
    const step = 1920 / segments;
    water.position.set(Math.round(camera.position.x / step) * step, 0, Math.round(camera.position.z / step) * step);
    water.visible = camera.position.y < 680;
    if (!water.visible || camera.position.y < 0) return;
    // Don't sample a render target while writing to it. Skip the extra
    // reflection once the deck is below the horizon or lost in fog.
    const nearDeck = camera.position.y > paving.level &&
      Math.hypot(camera.position.x - originX - pad.x, camera.position.y - pad.y, camera.position.z - pad.z) < 295;
    coast.map.value = paving.map.value = null;
    const target = renderer.getRenderTarget(),
      planes = renderer.clippingPlanes;
    const shadows = renderer.shadowMap.enabled;
    try {
      water.visible = false;
      renderer.shadowMap.enabled = false;
      renderer.clippingPlanes = clip;
      mirrorPlane(renderer, camera, coast, reflection);
      if (nearDeck) mirrorPlane(renderer, camera, paving, puddleView);
    } finally {
      renderer.setRenderTarget(target);
      renderer.clippingPlanes = planes;
      renderer.shadowMap.enabled = shadows;
      sky.position.copy(camera.position);
      water.visible = true;
      coast.map.value = reflection.texture;
      if (nearDeck) paving.map.value = puddleView.texture;
    }
  }
  return { reflect };
}
