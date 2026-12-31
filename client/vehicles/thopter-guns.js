// Mounts, traverse limits, heat and tracers for both flight scenes.
import * as THREE from "three";

export const MAX_DARTS = 80;
const TRACER = 13; // length of a dart's streak
const MUZZLE_X = 0.24; // the guns, in the craft model's own units
const PIVOT = new THREE.Vector3(0, -0.98, 2.95);
const BARREL = 1.05;
const FORWARD = new THREE.Vector3(0, 0, 1);
const { clamp } = THREE.MathUtils;
const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

export function createGunFactory(shadows) {
  const steel = new THREE.MeshStandardMaterial({ color: 0x3b3d3c, roughness: 0.42, metalness: 0.6 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xb08a4a, roughness: 0.4, metalness: 0.6 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x5a422f, roughness: 0.85, metalness: 0.1 });
  const glow = new THREE.MeshBasicMaterial({
    color: 0xffc46a,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const mesh = (geometry, material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = shadows;
    return m;
  };
  const along = (geometry) => geometry.rotateX(Math.PI / 2); // cylinders lie along +Z
  const parts = {
    jacket: along(new THREE.CylinderGeometry(0.095, 0.115, 0.5, 12)),
    barrel: along(new THREE.CylinderGeometry(0.045, 0.05, 0.8, 10)),
    ring: along(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 12)),
    flash: along(new THREE.ConeGeometry(0.26, 1.15, 8)).translate(0, 0, 0.57),
    drum: along(new THREE.CylinderGeometry(0.2, 0.2, 0.2, 14)),
    can: along(new THREE.CylinderGeometry(0.17, 0.2, 1.7, 12)),
    band: along(new THREE.CylinderGeometry(0.215, 0.215, 0.08, 12)),
    spike: along(new THREE.ConeGeometry(0.13, 0.5, 10)),
  };

  // The thumper as it is carried and as it falls: lying along +Z, spike first.
  function buildCanister() {
    const group = new THREE.Group();
    group.add(
      mesh(parts.can, wood),
      mesh(parts.band, brass, 0, 0, 0.55),
      mesh(parts.band, brass, 0, 0, -0.45),
      mesh(parts.spike, steel, 0, 0, 1.08)
    );
    return group;
  }

  function mountGuns(body, dragonfly = false) {
    if (dragonfly) body.add(mesh(new THREE.BoxGeometry(0.72, 0.36, 0.48), steel, 0, -0.78, PIVOT.z - 0.09));
    const guns = [-1, 1].map((side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * MUZZLE_X, PIVOT.y, PIVOT.z);
      const flash = new THREE.Mesh(parts.flash, glow);
      flash.position.z = BARREL;
      flash.visible = false;
      pivot.add(
        mesh(parts.jacket, steel, 0, 0, 0.18),
        mesh(parts.barrel, steel, 0, 0, 0.65),
        mesh(parts.ring, brass, 0, 0, 0.44),
        mesh(parts.ring, steel, 0, 0, 1.02),
        flash
      );
      body.add(pivot);
      return { pivot, flash, kick: 0 };
    });
    body.add(mesh(parts.drum, brass, 0, PIVOT.y - 0.05, PIVOT.z - 0.12));

    const q1 = new THREE.Quaternion(),
      q2 = new THREE.Quaternion();
    let next = 0;
    function muzzle(side, out) {
      return guns[side].pivot.localToWorld(out.set(0, 0, BARREL));
    }
    function turn(direction) {
      body.getWorldQuaternion(q1).invert().multiply(q2.setFromUnitVectors(FORWARD, direction));
      for (const gun of guns) gun.pivot.quaternion.copy(q1);
    }
    function fire(out) {
      muzzle(next, out);
      const gun = guns[next];
      next = 1 - next;
      gun.kick = 1;
      gun.flash.rotation.z = Math.random() * Math.PI;
    }
    function update(delta) {
      for (const gun of guns) {
        gun.kick = Math.max(0, gun.kick - delta * 14);
        gun.flash.visible = gun.kick > 0.45;
        gun.pivot.position.z = PIVOT.z - gun.kick * 0.12;
      }
    }
    return { guns, muzzle, turn, fire, update };
  }
  return { buildCanister, mountGuns };
}

export function aimGuns(gunDir, heading, traverse = GameTuning.raptorGunYaw) {
  const yaw = heading + clamp(wrap(Math.atan2(gunDir.x, gunDir.z) - heading), -traverse, traverse);
  const pitch = clamp(Math.asin(clamp(gunDir.y, -1, 1)), -GameTuning.raptorGunDown, GameTuning.raptorGunUp);
  gunDir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
}

export function heatGuns(craft, heat = GameTuning.raptorGunHeat) {
  craft.heat = Math.min(1, craft.heat + heat);
  craft.quiet = 0;
  if (craft.heat >= 1) craft.jammed = true;
}
export function coolGuns(craft, delta) {
  craft.quiet += delta;
  if (craft.quiet > GameTuning.raptorGunCoolDelay)
    craft.heat = Math.max(0, craft.heat - GameTuning.raptorGunCoolRate * delta);
  if (craft.jammed && craft.heat <= GameTuning.raptorGunReadyHeat) craft.jammed = false;
}
export function createTracers(scene) {
  const v1 = new THREE.Vector3(),
    q1 = new THREE.Quaternion();
  const streaks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.42, 0.42, TRACER),
    new THREE.MeshBasicMaterial({
      color: 0xffd08a,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      toneMapped: false,
    }),
    MAX_DARTS
  );
  streaks.frustumCulled = false;
  streaks.count = 0;
  scene.add(streaks);

  const matrix = new THREE.Matrix4(),
    unit = new THREE.Vector3(1, 1, 1);

  return (darts) => {
    streaks.count = darts.length;
    darts.forEach((dart, i) => {
      q1.setFromUnitVectors(FORWARD, dart.direction);
      const length = Math.min(1, dart.travelled / TRACER);
      v1.copy(dart.position).addScaledVector(dart.direction, -TRACER * length * 0.5);
      streaks.setMatrixAt(i, matrix.compose(v1, q1, unit.set(1, 1, Math.max(0.01, length))));
    });
    streaks.instanceMatrix.needsUpdate = true;
  };
}
