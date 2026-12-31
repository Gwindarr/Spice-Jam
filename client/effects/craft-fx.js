// Shared by all aircraft. Impacts are immediate. Scorch, smoke and fire follow
// actual hull health, including damage received in a multiplayer snapshot.
import * as THREE from "three";

const { randFloat: rand, clamp, smoothstep } = THREE.MathUtils;
const UP = new THREE.Vector3(0, 1, 0);
const TAU = 2 * Math.PI;

// Camera-facing plumes. Sample the desert noise lattice at several scales so
// each expanding lobe cools unevenly from a hot core through flame into soot.
function plumeMaterial(noise) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uNoise: { value: noise } },
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec2 vUv;
      varying vec3 vFire;
      void main() {
        vec4 mvPosition = modelViewMatrix * instanceMatrix[3];
        mvPosition.xy += position.xy * instanceMatrix[0].x;
        vUv = uv * 2.0 - 1.0;
        vFire = instanceColor; // temperature, opacity, noise offset
        vFire.y *= smoothstep(1.0, 6.0, -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform sampler2D uNoise;
      varying vec2 vUv;
      varying vec3 vFire;
      void main() {
        float r2 = dot(vUv, vUv);
        if (r2 > 1.0) discard;
        vec2 p = vUv * 0.023 + vFire.z;
        float n = texture2D(uNoise, p).r * 0.50
                + texture2D(uNoise, p * 2.4).r * 0.28
                + texture2D(uNoise, p * 5.6).r * 0.15
                + texture2D(uNoise, p * 12.0).r * 0.07;
        float density = 0.63 - r2 + (n - 0.5) * 1.18;
        float alpha = smoothstep(-0.16, 0.38, density) * (1.0 - smoothstep(0.54, 1.0, r2));
        float heat = vFire.x * (0.39 + density);
        vec3 soot = vec3(0.105, 0.084, 0.073) * (0.18 + n + 0.53 * vUv.y);
        vec3 fire = mix(vec3(0.55, 0.042, 0.005), vec3(4.0, 0.59, 0.025), smoothstep(0.20, 0.72, heat));
        fire += vec3(5.0, 3.7, 1.2) * smoothstep(0.68, 1.25, heat);
        gl_FragColor = vec4(mix(soot, fire, smoothstep(0.08, 0.29, heat)), alpha * vFire.y);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

export function createCraftFX({ scene, camera, dustFX, noise, groundAt }) {
  const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3();
  const color = new THREE.Color(), vent = new THREE.Vector3(), direction = new THREE.Vector3();
  const damage = new Map();
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let recoil = 0, rumble = 0, time = 0;

  // Bounded batches allow overlapping kills, including both sides of a ram.
  function batch(name, geometry, material, capacity) {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.name = name;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
    scene.add(mesh);
    const items = [];
    return {
      mesh, items,
      add(item) {
        if (items.length === capacity) items.shift();
        items.push(item);
      },
      upload() {
        mesh.visible = mesh.count > 0;
        if (!mesh.visible) return;
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor.needsUpdate = true;
      },
    };
  }

  const clouds = batch("Craft fire and smoke", new THREE.PlaneGeometry(), plumeMaterial(noise), 256);
  const fragments = batch("Craft sparks and shrapnel", new THREE.IcosahedronGeometry(1),
    new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }), 384);
  clouds.mesh.renderOrder = 21;
  fragments.mesh.renderOrder = 22;
  const light = new THREE.PointLight(0xff9c47, 0, 110, 1.7);
  scene.add(light);

  function flash(point, intensity, distance = 110) {
    if (intensity < light.intensity) return;
    light.position.copy(point);
    light.intensity = intensity;
    light.distance = distance;
  }

  function puff(point, size, life, heat, opacity, rise, delay = 0) {
    clouds.add({
      position: point.clone(), size, life, heat, opacity, rise, age: -delay, seed: Math.random(),
    });
  }

  function updateClouds(delta) {
    const mesh = clouds.mesh;
    mesh.count = 0;
    for (let i = 0; i < clouds.items.length;) {
      const p = clouds.items[i];
      p.age += delta;
      if (p.age >= p.life) { clouds.items.splice(i, 1); continue; }
      i++;
      if (p.age < 0) continue;
      const t = p.age / p.life;
      const size = p.size * (0.29 + 0.71 * (1 - (1 - t) ** 4));
      p.position.x += delta * (1.4 + p.seed * 1.8);
      p.position.y += delta * p.rise;
      const k = mesh.count++;
      mesh.setMatrixAt(k, matrix.makeScale(size, size, size).setPosition(p.position));
      mesh.setColorAt(k, color.setRGB(p.heat * (1 - smoothstep(t, 0, 0.7)),
        p.opacity * (1 - smoothstep(t, 0.22, 1)), p.seed + p.age * 0.009));
    }
    clouds.upload();
  }

  function spray(point, count, speed, bias, chunks = false) {
    for (let i = 0; i < count; i++) {
      const velocity = new THREE.Vector3().randomDirection();
      velocity.y = Math.abs(velocity.y) * 0.95 + 0.1;
      if (bias) velocity.addScaledVector(bias, 0.39);
      velocity.normalize().multiplyScalar(rand(0.4, 1) * speed);
      const chip = !chunks && i % 5 === 4;
      fragments.add({
        position: point.clone(), velocity, age: 0, spin: rand(-9, 9),
        life: chunks ? rand(1.2, 2.6) : rand(0.15, 0.42) * (speed / 56),
        size: chunks ? rand(0.65, 1.8) : chip ? rand(0.29, 0.53) : rand(0.16, 0.29), chunks, chip, trail: 0,
      });
    }
  }

  function updateFragments(delta) {
    const mesh = fragments.mesh;
    mesh.count = 0;
    for (let i = fragments.items.length - 1; i >= 0; i--) {
      const p = fragments.items[i], v = p.velocity, pos = p.position;
      p.age += delta;
      const t = p.age / p.life;
      v.y -= 50 * delta;
      pos.addScaledVector(v, delta);
      if (t >= 1 || (p.chunks && v.y < 0 && pos.y < groundAt(pos.x, pos.z))) {
        fragments.items.splice(i, 1);
        continue;
      }
      const size = p.size * (1 - t ** 3);
      if (p.chunks || p.chip) {
        rotation.setFromAxisAngle(direction.copy(v).normalize(), p.spin * p.age);
        scale.set(size, size * 0.28, size * 1.8);
        color.setRGB(0.046 + 2.5 * (1 - t) ** 14, 0.031 + 0.24 * (1 - t) ** 16, 0.022);
        // The larger pieces trail burning fuel along their own ballistic arcs.
        if (p.size > 1.23 && p.age < 0.95 && (p.trail -= delta) <= 0) {
          p.trail += 0.042;
          puff(pos, 4.5, 0.86, 0.8 - p.age * 0.72, 0.88, 3);
        }
      } else {
        rotation.setFromUnitVectors(UP, direction.copy(v).normalize());
        scale.set(size, size * v.length() * 0.18, size);
        color.setRGB(8 * (1 - t) ** 2, 3.2 * (1 - t) ** 4, 0.64 * (1 - t) ** 6);
      }
      mesh.setMatrixAt(mesh.count, matrix.compose(pos, rotation, scale));
      mesh.setColorAt(mesh.count++, color);
    }
    fragments.upload();
  }

  function updateDamage(craft, delta) {
    const { group, hullMeshes } = craft.model;
    const health = craft.down ? 1 : clamp(craft.health / craft.frame.hp, 0, 1);
    let d = damage.get(craft);
    if (!d) {
      if (health === 1) return;
      const armor = new Set(hullMeshes.map(m => m.material).filter(m => m.emissive && !m.transparent));
      const materials = Array.from(armor, m => ({ m, base: m.color.clone(), glow: m.emissive.clone() }));
      d = { materials, health: 1, pulse: 0, smoke: 0 };
      damage.set(craft, d);
    }
    if (health < d.health) d.pulse = 1;
    if (health === 1) d.pulse = 0;
    d.health = health;
    for (const { m, base, glow } of d.materials) {
      m.color.copy(base).multiplyScalar(0.28 + 0.72 * health);
      m.emissive.copy(glow);
      m.emissive.r += 1.9 * d.pulse;
      m.emissive.g += 0.39 * d.pulse;
      m.emissive.b += 0.045 * d.pulse;
    }
    d.pulse = Math.max(0, d.pulse - delta * 12);
    if (health === 1) { damage.delete(craft); return; }
    if (!group.visible || camera.position.distanceToSquared(group.position) > 750 ** 2) return;
    // Fresh impacts still flash and leave scorch marks. Only sustained
    // damage produces a continuous trail from the moving engine bay.
    if (health > 0.65) return;
    d.smoke -= delta;
    if (d.smoke > 0) return;
    d.smoke += 0.045 + 0.12 * health ** 2;
    const burning = health < 0.30;
    hullMeshes[0].parent.localToWorld(vent.set(0.58, craft.modelType === "lighter" ? 1.3 : 0.76, -1.65));
    puff(vent, 6 + 9 * (1 - health), 1.1 + 1.35 * (1 - health), 0, 0.98 - 0.51 * health, 10 + 4 * health);
    if (burning) {
      puff(vent, rand(6, 10), 0.48, 1.1, 1, 10);
      if (Math.random() < 0.32) spray(vent, 3, 30, UP);
    }
  }

  function shock(amount) { rumble = Math.max(rumble, amount); }

  function shatter(point) {
    spray(point, 76, 90);
    spray(point, 18, 57, null, true);
  }

  function explode(point) {
    const range = camera.position.distanceTo(point);
    shock(1 - smoothstep(range, 20, 290));
    flash(point, 4700);
    // The initial flash gives way to staggered pockets of burning fuel.
    puff(point, 46, 0.22, 2.2, 1, 3);
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4, radius = rand(3, 15);
      vent.set(Math.cos(a) * radius, rand(0, 7), Math.sin(a) * radius).add(point);
      const delay = i * 0.019;
      puff(vent, rand(23, 38), rand(3.2, 5.4), 0, 0.94, rand(6, 10), delay + 0.12);
      puff(vent, rand(19, 32), rand(0.82, 1.6), rand(0.82, 1.45), 1, rand(7, 15), delay);
    }
    shatter(point);
    // Only a low blast sends a pressure front through the sand.
    const ground = groundAt(point.x, point.z);
    if (point.y - ground > 19) return;
    for (let i = 0; i < 60; i++) {
      const a = TAU * i / 60, x = Math.cos(a), z = Math.sin(a), speed = rand(43, 59);
      dustFX.emit(point.x + x * 4, ground + 1, point.z + z * 4, x * speed, rand(5, 10), z * speed,
        { size: 5, grow: 19, alpha: 0.85, life: rand(1.35, 2.4), drag: 1.25, gravity: 4 });
    }
  }

  return {
    explode, shatter, shock, flash,
    exhaust(point) {
      puff(point, 3.5, 0.68, 0.06, 0.48, 1);
    },
    // A shoulder rocket leaves a hot core and a smoke line that hangs long enough to follow by eye.
    rocketTrail(point) {
      puff(point, 2.1, 0.19, 1.6, .83, 0);
      puff(point, 3.6, 1.05, 0.05, 0.5, 1.5);
    },
    burst(point) {
      flash(point, 1700);
      shock(0.46 * (1 - smoothstep(camera.position.distanceTo(point), 18, 195)));
      puff(point, 25, 0.24, 2.2, 1, 4);
      puff(point, 21, 0.63, 1.1, 0.95, 6);
      puff(point, 23, 1.7, 0.02, 0.76, 6, 0.12);
      spray(point, 36, 68);
    },
    // A rocket going off against a hull: a fireball, torn plating and smoke that hangs on.
    rocketHit(point) {
      flash(point, 3200);
      shock(0.7 * (1 - smoothstep(camera.position.distanceTo(point), 18, 230)));
      puff(point, 34, 0.26, 2.4, 1, 4);
      for (let i = 0; i < 5; i++) {
        vent.set(rand(-6, 6), rand(0, 5), rand(-6, 6)).add(point);
        puff(vent, rand(17, 26), rand(0.7, 1.3), rand(0.9, 1.4), 1, rand(6, 11), i * 0.03);
        puff(vent, rand(20, 30), rand(2.6, 4.2), 0, 0.9, rand(5, 9), 0.1 + i * 0.03);
      }
      spray(point, 46, 78);
    },
    muzzle(point, local, size = 1) {
      if (local) recoil = 1;
      flash(point, 260 * size);
      puff(point, 7.8 * size, 0.105, 2.7, 1, 0);
      puff(point, 3 * size, 0.34, 0, 0.24, 3);
    },
    rifleHit(point) {
      // A brief fleck of dust, sized for a person rather than a hull.
      flash(point, 26, 6);
      puff(point, 1.4, .13, .9, .72, 1);
      puff(point, 1.9, .26, .06, .36, 1.8);
    },
    impact(point, direction, armor) {
      flash(point, armor ? 460 : 190);
      puff(point, armor ? 11 : 6, 0.16, 1.95, 1, 2);
      if (armor) puff(point, 9, 0.68, 0.27, 0.83, 9);
      spray(point, armor ? 19 : 7, armor ? 72 : 42, direction);
    },
    update(delta, crafts) {
      time += delta;
      recoil = Math.max(0, recoil - delta * 9);
      rumble = Math.max(0, rumble - delta * 2);
      light.intensity *= Math.exp(-(light.intensity > 500 ? 5 : 23) * delta);
      for (const craft of crafts) updateDamage(craft, delta);
      updateFragments(delta);
      updateClouds(delta);
    },
    get shaking() { return !reduceMotion && (recoil > 0 || rumble > 0); },
    shakeView(view) {
      if (!this.shaking) return;
      view.translateZ(0.51 * recoil ** 2);
      view.rotateX(0.0035 * recoil ** 2 + 0.012 * rumble * Math.sin(time * 69));
      view.rotateZ(0.016 * rumble * Math.cos(time * 51));
    },
  };
}
