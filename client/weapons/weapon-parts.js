import * as THREE from "three";

export function toolkit(shadows) {
  const group = new THREE.Group();
  const add = (geometry, material, forward = 0, up = 0, side = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(up, forward, side);
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
    group.add(mesh);
    return mesh;
  };
  const trace = (path, points) => points.forEach(([forward, up], i) => (i ? path.lineTo(up, forward) : path.moveTo(up, forward)));
  const plate = (points, width, material, { bevel = 0.018, hole = null, side = 0 } = {}) => {
    const shape = new THREE.Shape();
    trace(shape, points);
    shape.closePath();
    if (hole) {
      const cut = new THREE.Path();
      trace(cut, hole);
      cut.closePath();
      shape.holes.push(cut);
    }
    const depth = Math.max(0.005, width - (bevel * 2));
    const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2 });
    geometry.translate(0, 0, -depth / 2);
    return add(geometry, material, 0, 0, side);
  };
  // A round part along the barrel, from `start` to `end`.
  const tube = (start, end, radius, material, up = 0, side = 0, endRadius = radius) =>
    add(new THREE.CylinderGeometry(endRadius, radius, end - start, 16), material, (start + end) / 2, up, side);
  const ring = (forward, radius, thickness, material, up = 0) => {
    const mesh = add(new THREE.TorusGeometry(radius, thickness, 8, 20), material, forward, up);
    mesh.rotation.x = Math.PI / 2;
    return mesh;
  };
  return { group, add, plate, tube, ring };
}

export const metal = (color, roughness = 0.42, metalness = 0.55) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
export const glow = (color, emissive, emissiveIntensity) => new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity, roughness: 0.2 });
