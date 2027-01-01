// Each level covers a 6x6 square, minus the 3x3 hole filled by the finer
// level. Snap the origin to a parent grid line so that hole is always exact.
export function* duneTiles(x, z, steps, segments) {
  let inner;
  for (const step of steps) {
    const size = step * segments;
    const left = 2 * Math.floor(x / (2 * size)) - 2;
    const top = 2 * Math.floor(z / (2 * size)) - 2;
    const outer = step === steps.at(-1);
    for (let j = top; j < top + 6; j++) {
      for (let i = left; i < left + 6; i++) {
        if (inner && i >= inner.left && i < inner.left + 3 && j >= inner.top && j < inner.top + 3) continue;
        const edges = outer ? 0 : (i === left ? 1 : 0) | (i === left + 5 ? 2 : 0)
          | (j === top ? 4 : 0) | (j === top + 5 ? 8 : 0);
        yield { x: i * size, z: j * size, step, edges };
      }
    }
    inner = { left: left / 2, top: top / 2 };
  }
}

// Collapse every other perimeter vertex onto its neighbour. The two grids
// then share exactly the same triangles' endpoints, even at a sharp crest.
export function duneIndices(segments, edges) {
  function vertex(i, j) {
    if ((i === 0 && (edges & 1)) || (i === segments && (edges & 2))) j -= j % 2;
    if ((j === 0 && (edges & 4)) || (j === segments && (edges & 8))) i -= i % 2;
    return j * (segments + 1) + i;
  }
  const index = [];
  for (let j = 0; j < segments; j++) {
    for (let i = 0; i < segments; i++) {
      const a = vertex(i, j);
      const b = vertex(i + 1, j);
      const c = vertex(i, j + 1);
      const d = vertex(i + 1, j + 1);
      // At the far corner the usual diagonal would span a collapsed
      // vertex, leaving a vertical sliver on a non-planar height field.
      if (i === segments - 1 && j === segments - 1 && (edges & 10) === 10) {
        index.push(a, c, d, a, d, b);
      } else {
        index.push(a, c, b, b, c, d);
      }
    }
  }
  return new Uint16Array(index);
}
