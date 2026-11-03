const WELD_TOLERANCE = 1e-5; // of the model radius: only vertices a UV seam or a hard edge split apart (same position) share an id

/** A weld id per vertex: vertices at one position (to 1e-5 of the radius) get the same id, so a UV seam does not cut the mesh. */
export function buildWeldTopology(positions: Float32Array, radius: number): Int32Array {
  const count = positions.length / 3;
  const inverseCell = 1 / Math.max(radius * WELD_TOLERANCE, 1e-12);
  const weldOfVertex = new Int32Array(count);
  const cells = new Float64Array(count * 3); // the cell of each weld id, to tell a hash collision from a real match
  const buckets = new Map<number, number[]>();
  let welds = 0;
  for (let v = 0; v < count; v += 1) {
    const cx = Math.round(positions[v * 3]! * inverseCell);
    const cy = Math.round(positions[v * 3 + 1]! * inverseCell);
    const cz = Math.round(positions[v * 3 + 2]! * inverseCell);
    const hash = (Math.imul(cx | 0, 73856093) ^ Math.imul(cy | 0, 19349663) ^ Math.imul(cz | 0, 83492791)) | 0;
    let bucket = buckets.get(hash);
    if (!bucket) {
      bucket = [];
      buckets.set(hash, bucket);
    }
    let found = -1;
    for (const id of bucket) {
      if (cells[id * 3] === cx && cells[id * 3 + 1] === cy && cells[id * 3 + 2] === cz) {
        found = id;
        break;
      }
    }
    if (found < 0) {
      found = welds;
      welds += 1;
      cells[found * 3] = cx;
      cells[found * 3 + 1] = cy;
      cells[found * 3 + 2] = cz;
      bucket.push(found);
    }
    weldOfVertex[v] = found;
  }
  return weldOfVertex;
}
