// Small mesh builder for buildings: tapered boxes, lathed shapes, lofts, stairs and cloth, merged
// into a few chunks so a whole city draws in a handful of calls. It also gathers the collision shape.
// The server only requests the solid triangles, so it needs no renderer.
(function (root, createCityKit) {
  if (typeof module === "object" && module.exports) module.exports = createCityKit;
  else root.createCityKit = createCityKit;
})(globalThis, function createCityKit(THREE) {
  const CHUNK = 150;
  const linear = new Map();
  function rgb(hex) {
    if (!linear.has(hex)) linear.set(hex, new THREE.Color(hex));
    return linear.get(hex);
  }

  const chunks = new Map(); // "stone:0,1" -> { pos, nrm, col, wear }
  const solid = [];

  function bucket(layer, x, z) {
    const key = `${layer}:${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
    if (!chunks.has(key)) chunks.set(key, { layer, pos: [], nrm: [], col: [], wear: [] });
    return chunks.get(key);
  }

  function triangle(b, p, q, r, color, wear, normals) {
    let n = normals;
    if (!n) {
      const ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2];
      const bx = r[0] - p[0], by = r[1] - p[1], bz = r[2] - p[2];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
      const l = Math.hypot(x, y, z);
      if (l < 1e-9) return;
      const flat = [x / l, y / l, z / l];
      n = [flat, flat, flat];
    }
    b.pos.push(...p, ...q, ...r);
    b.nrm.push(...n[0], ...n[1], ...n[2]);
    for (let i = 0; i < 3; i += 1) { b.col.push(color.r, color.g, color.b); b.wear.push(wear); }
  }

  // style: color, wear (1 plaster and stone, 0 metal and cloth), solid, layer, hidden (collision only)
  function quad(p, q, r, s, style = {}) {
    const { color = 0xffffff, wear = 1, layer = "stone", solid: hard = false, hidden = false, both = false } = style;
    if (THREE && !hidden) {
      const b = bucket(layer, p[0], p[2]), c = rgb(color);
      triangle(b, p, q, r, c, wear);
      triangle(b, p, r, s, c, wear);
      if (both) { triangle(b, r, q, p, c, wear); triangle(b, s, r, p, c, wear); }
    }
    if (hard) solid.push(...p, ...q, ...r, ...p, ...r, ...s);
  }

  // A box standing on y, w along x and d along z before turning by yaw. taper: how far each wall
  // leans in by the top.
  function box(x, y, z, w, h, d, style = {}) {
    const { yaw = 0, taper = 0, under = false } = style;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const at = (sx, sz, top) => {
      const u = sx * (w / 2 - (top ? taper : 0)), v = sz * (d / 2 - (top ? taper : 0));
      return [x + u * c + v * s, y + (top ? h : 0), z - u * s + v * c];
    };
    const lo = [at(-1, 1, 0), at(1, 1, 0), at(1, -1, 0), at(-1, -1, 0)];
    const hi = [at(-1, 1, 1), at(1, 1, 1), at(1, -1, 1), at(-1, -1, 1)];
    for (let i = 0; i < 4; i += 1) {
      const j = (i + 1) % 4;
      quad(lo[i], lo[j], hi[j], hi[i], style);
    }
    quad(hi[0], hi[1], hi[2], hi[3], style);
    if (under) quad(lo[3], lo[2], lo[1], lo[0], style);
  }

  // Turns a [radius, height] outline around a vertical axis.
  function lathe(x, y, z, outline, sides, style = {}) {
    const { color = 0xffffff, wear = 1, layer = "stone", solid: hard = false } = style;
    const b = THREE && bucket(layer, x, z), c = THREE && rgb(color);
    for (let k = 0; k + 1 < outline.length; k += 1) {
      const [r0, y0] = outline[k], [r1, y1] = outline[k + 1];
      const l = Math.hypot(y1 - y0, r0 - r1) || 1, nr = (y1 - y0) / l, ny = (r0 - r1) / l;
      for (let i = 0; i < sides; i += 1) {
        const a = (i / sides) * Math.PI * 2, e = ((i + 1) / sides) * Math.PI * 2;
        const at = (r, h, t) => [x + Math.cos(t) * r, y + h, z - Math.sin(t) * r];
        const na = [Math.cos(a) * nr, ny, -Math.sin(a) * nr], ne = [Math.cos(e) * nr, ny, -Math.sin(e) * nr];
        const p = at(r0, y0, a), q = at(r0, y0, e), r = at(r1, y1, e), s = at(r1, y1, a);
        if (r0 > 0) { if (THREE) triangle(b, p, q, r, c, wear, [na, ne, ne]); if (hard) solid.push(...p, ...q, ...r); }
        if (r1 > 0) { if (THREE) triangle(b, p, r, s, c, wear, [na, ne, na]); if (hard) solid.push(...p, ...r, ...s); }
      }
    }
  }

  // Skins a row of closed rings (each the same number of points, anticlockwise seen from the end).
  function loft(rings, style = {}) {
    for (let k = 0; k + 1 < rings.length; k += 1) {
      const a = rings[k], b = rings[k + 1];
      for (let i = 0; i < a.length; i += 1) {
        const j = (i + 1) % a.length;
        quad(a[i], a[j], b[j], b[i], style);
      }
    }
    for (const [ring, flip] of [[rings[0], true], [rings.at(-1), false]]) {
      for (let i = 1; i + 1 < ring.length; i += 1) {
        const [q, r] = flip ? [ring[i + 1], ring[i]] : [ring[i], ring[i + 1]];
        quad(ring[0], q, r, ring[0], style);
      }
    }
  }

  // Steps climbing from (x, z) along the unit direction (dx, dz). Feet get a smooth ramp.
  function stairs(x, y, z, dx, dz, run, rise, width, style = {}) {
    const steps = Math.max(2, Math.round(rise / 0.85)), sx = -dz * width / 2, sz = dx * width / 2;
    const yaw = Math.atan2(dx, dz);
    for (let i = 0; i < steps; i += 1) {
      const t = (i + 0.5) / steps * run;
      box(x + dx * t, y, z + dz * t, width, (i + 1) / steps * rise, run / steps, { ...style, yaw, solid: false });
    }
    const ex = x + dx * run, ez = z + dz * run, hidden = { hidden: true, solid: true };
    const a = [x - sx, y, z - sz], b = [x + sx, y, z + sz];
    const c = [ex + sx, y + rise, ez + sz], d = [ex - sx, y + rise, ez - sz];
    quad(a, b, c, d, hidden);
    const drop = p => [p[0], y, p[2]];
    quad(b, drop(c), c, b, hidden);
    quad(a, d, drop(d), a, hidden);
    quad(drop(d), d, c, drop(c), hidden);
  }

  // Cloth slung between two level edges, sagging in the middle.
  function cloth(a, b, c, d, sag, style = {}) {
    const n = 6, mix = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t - sag * 4 * t * (1 - t), p[2] + (q[2] - p[2]) * t];
    for (let i = 0; i < n; i += 1) {
      quad(mix(a, d, i / n), mix(b, c, i / n), mix(b, c, (i + 1) / n), mix(a, d, (i + 1) / n), { wear: 0, both: true, ...style });
    }
  }

  function finish(origin, materials, { shadows = true } = {}) {
    const group = new THREE.Group();
    group.position.copy(origin);
    for (const [name, b] of chunks) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
      geometry.setAttribute("normal", new THREE.Float32BufferAttribute(b.nrm, 3));
      geometry.setAttribute("color", new THREE.Float32BufferAttribute(b.col, 3));
      geometry.setAttribute("aWear", new THREE.Float32BufferAttribute(b.wear, 1));
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, materials[b.layer]);
      mesh.name = `City-${name}`;
      mesh.castShadow = shadows && b.layer === "stone";
      mesh.receiveShadow = shadows;
      group.add(mesh);
    }
    group.updateMatrixWorld(true);
    group.traverse(o => { o.matrixAutoUpdate = false; });
    const shape = new THREE.BufferGeometry();
    shape.setAttribute("position", new THREE.Float32BufferAttribute(solid, 3));
    const collisionMesh = new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ visible: false }));
    collisionMesh.position.copy(origin);
    return { group, collisionMesh };
  }

  return { box, quad, lathe, loft, stairs, cloth, finish, solid };
});
