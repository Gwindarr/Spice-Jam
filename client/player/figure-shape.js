// Cross sections from bottom to top, in the figure's +Z forward space.
// Each row is [height, half width, half depth, forward offset]. Close a
// surface by tapering the first/last ring to a point, or leave it open.
import * as THREE from "three";

export function contour(rows, shape, sides = 32) {
  const vertices = [], indices = [];
  const p = new THREE.Vector3();
  rows.forEach(([y, width, depth, offset = 0], i) => {
    for (let j = 0; j < sides; j += 1) {
      const angle = j * Math.PI * 2 / sides;
      p.set(width * Math.sin(angle), y, offset + depth * Math.cos(angle));
      if (shape) shape(p, angle, i);
      vertices.push(p.x, p.y, p.z);
      if (i === 0) continue;
      const a = (i - 1) * sides + j, b = (i - 1) * sides + (j + 1) % sides;
      indices.push(a, b, a + sides, b, b + sides, a + sides);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
