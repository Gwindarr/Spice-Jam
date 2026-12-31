import * as THREE from "three";

export function crashDamage(closing) {
  if (!(closing > GameTuning.raptorCrashSafeSpeed)) return 0;
  return (Math.min(closing, 140) - GameTuning.raptorCrashSafeSpeed) * GameTuning.raptorCrashDamagePerSpeed;
}

// A fireball, dark smoke that rises, a flash of light and flying debris, reused for every explosion.
export function createBlast(scene) {
  const group = new THREE.Group();
  const glow = (color, opacity) =>
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
  const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), glow(0xff6a14, 1));
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), glow(0xfff0b0, 1));
  const puffGeometry = new THREE.IcosahedronGeometry(1, 2);
  const puffs = Array.from({ length: 7 }, (_, i) => {
    const mesh = new THREE.Mesh(
      puffGeometry,
      new THREE.MeshBasicMaterial({ color: 0x1d1712, transparent: true, depthWrite: false })
    );
    const angle = (i / 7) * Math.PI * 2;
    return {
      mesh,
      x: Math.cos(angle) * (i ? 5 : 0),
      z: Math.sin(angle) * (i ? 5 : 0),
      rise: 9 + (i % 3) * 5,
      size: 5 + (i % 4) * 1.6,
    };
  });
  const light = new THREE.PointLight(0xff9040, 0, 260, 1.6);
  const count = 90;
  const positions = new Float32Array(count * 3),
    speeds = new Float32Array(count * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const debris = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({ color: 0xffb050, size: 1.6, transparent: true, depthWrite: false, toneMapped: false })
  );
  debris.frustumCulled = false;
  group.add(...puffs.map((p) => p.mesh), ball, core, debris);
  group.visible = false;
  // The light stays in the scene, dark, so a blast does not change the light count
  // and force every lit shader to be rebuilt.
  scene.add(group, light);
  let age = Infinity;
  return {
    clear() {
      age = Infinity;
      light.intensity = 0;
      group.visible = false;
    },
    at(position) {
      group.position.copy(position);
      light.position.copy(position);
      for (let i = 0; i < count; i += 1) {
        const a = Math.random() * Math.PI * 2,
          up = 0.2 + Math.random() * 0.9,
          v = 25 + Math.random() * 55;
        positions.set([0, 0, 0], i * 3);
        speeds.set([Math.cos(a) * v * (1 - up * 0.5), up * v, Math.sin(a) * v * (1 - up * 0.5)], i * 3);
      }
      age = 0;
      group.visible = true;
    },
    update(delta) {
      if (age === Infinity) return;
      age += delta;
      const t = age / 3.2;
      if (t >= 1) {
        age = Infinity;
        light.intensity = 0;
        group.visible = false;
        return;
      }
      const burst = 1 - Math.pow(1 - Math.min(1, age / 0.35), 3); // fast out, then it hangs
      ball.scale.setScalar(2 + 13 * burst);
      ball.material.opacity = Math.max(0, 1 - age / 0.9);
      core.scale.setScalar(1 + 8 * burst);
      core.material.opacity = Math.max(0, 1 - age / 0.45);
      for (const puff of puffs) {
        puff.mesh.position.set(puff.x * (1 + t * 1.5), 2 + puff.rise * Math.sqrt(t) * 2.2, puff.z * (1 + t * 1.5));
        puff.mesh.scale.setScalar(puff.size * (0.4 + 1.5 * Math.sqrt(t)));
        puff.mesh.material.opacity = 0.85 * Math.min(1, age / 0.25) * (1 - t) ** 1.5;
      }
      light.intensity = 1200 * Math.max(0, 1 - age / 0.7);
      for (let i = 0; i < count; i += 1) {
        speeds[i * 3 + 1] -= 60 * delta;
        for (let k = 0; k < 3; k += 1) positions[i * 3 + k] += speeds[i * 3 + k] * delta;
      }
      geometry.attributes.position.needsUpdate = true;
      debris.material.opacity = Math.max(0, 1 - age / 1.6);
    },
  };
}
