import type { LoadedModel, UvOverlapReport } from './modelTypes';

const RASTER_SIZE = 1024;
const MIN_REPORTED_OVERLAP_PCT = 0.1;

// An island is a set of triangles joined through shared vertex indices (seams are split vertices).
function labelIslands(indices: ArrayLike<number>, vertexCount: number): Int32Array {
  const parent = new Int32Array(vertexCount).map((_, i) => i);
  const find = (vertex: number): number => {
    let root = vertex;
    while (parent[root] !== root) root = parent[root]!;
    while (parent[vertex] !== root) {
      const next = parent[vertex]!;
      parent[vertex] = root;
      vertex = next;
    }
    return root;
  };
  for (let t = 0; t < indices.length; t += 3) {
    const a = find(indices[t]!);
    parent[find(indices[t + 1]!)] = a;
    parent[find(indices[t + 2]!)] = a;
  }
  const islandOfTriangle = new Int32Array(indices.length / 3);
  for (let t = 0; t < islandOfTriangle.length; t += 1) islandOfTriangle[t] = find(indices[t * 3]!);
  return islandOfTriangle;
}

function signedUvArea(uv: ArrayLike<number>, a: number, b: number, c: number): number {
  return (
    ((uv[2 * b]! - uv[2 * a]!) * (uv[2 * c + 1]! - uv[2 * a + 1]!) -
      (uv[2 * c]! - uv[2 * a]!) * (uv[2 * b + 1]! - uv[2 * a + 1]!)) /
    2
  );
}

// Marks every pixel whose centre lies in the triangle with the island id; sets `shared` on pixels two islands reach.
function rasterizeIsland(
  uv: ArrayLike<number>,
  a: number,
  b: number,
  c: number,
  island: number,
  owner: Int32Array,
  shared: Uint8Array,
): void {
  const ax = uv[2 * a]! * RASTER_SIZE;
  const ay = uv[2 * a + 1]! * RASTER_SIZE;
  const bx = uv[2 * b]! * RASTER_SIZE;
  const by = uv[2 * b + 1]! * RASTER_SIZE;
  const cx = uv[2 * c]! * RASTER_SIZE;
  const cy = uv[2 * c + 1]! * RASTER_SIZE;
  const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
  if (area === 0) return;
  const sign = area > 0 ? 1 : -1;
  const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
  const maxX = Math.min(RASTER_SIZE - 1, Math.ceil(Math.max(ax, bx, cx)));
  const minY = Math.max(0, Math.floor(Math.min(ay, by, cy)));
  const maxY = Math.min(RASTER_SIZE - 1, Math.ceil(Math.max(ay, by, cy)));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const w0 = sign * ((bx - ax) * (py - ay) - (by - ay) * (px - ax));
      const w1 = sign * ((cx - bx) * (py - by) - (cy - by) * (px - bx));
      const w2 = sign * ((ax - cx) * (py - cy) - (ay - cy) * (px - cx));
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      const pixel = y * RASTER_SIZE + x;
      const current = owner[pixel]!;
      if (current === -1) owner[pixel] = island;
      else if (current !== island) shared[pixel] = 1;
    }
  }
}

// R48: UV islands that lie on top of each other, and islands whose orientation differs from the rest of the model.
export function checkUvOverlap(model: LoadedModel): UvOverlapReport {
  const uvAttribute = model.geometry.getAttribute('uv');
  const index = model.geometry.index;
  if (!uvAttribute || !index) return { overlappingAreaPct: 0, mirroredIslands: 0, warnings: [] };

  const uv = uvAttribute.array;
  const indices = index.array;
  const islandOfTriangle = labelIslands(indices, uvAttribute.count);

  const owner = new Int32Array(RASTER_SIZE * RASTER_SIZE).fill(-1);
  const shared = new Uint8Array(RASTER_SIZE * RASTER_SIZE);
  const orientationByIsland = new Map<number, number>();
  let modelOrientation = 0;
  for (let t = 0; t < islandOfTriangle.length; t += 1) {
    const a = indices[t * 3]!;
    const b = indices[t * 3 + 1]!;
    const c = indices[t * 3 + 2]!;
    const island = islandOfTriangle[t]!;
    const area = signedUvArea(uv, a, b, c);
    orientationByIsland.set(island, (orientationByIsland.get(island) ?? 0) + area);
    modelOrientation += area;
    rasterizeIsland(uv, a, b, c, island, owner, shared);
  }

  let covered = 0;
  let overlapped = 0;
  for (let pixel = 0; pixel < owner.length; pixel += 1) {
    if (owner[pixel] === -1) continue;
    covered += 1;
    overlapped += shared[pixel]!;
  }
  const rawPct = covered === 0 ? 0 : (overlapped / covered) * 100;
  const overlappingAreaPct = rawPct < MIN_REPORTED_OVERLAP_PCT ? 0 : Math.round(rawPct * 10) / 10;

  let mirroredIslands = 0;
  for (const area of orientationByIsland.values()) {
    if (Math.sign(area) !== Math.sign(modelOrientation) && area !== 0) mirroredIslands += 1;
  }

  const warnings: string[] = [];
  if (overlappingAreaPct > 0) {
    warnings.push(`${overlappingAreaPct}% of the used UV area is covered by more than one island; a bake would blend or overwrite those texels.`);
  }
  if (mirroredIslands > 0) {
    warnings.push(`${mirroredIslands} mirrored UV island${mirroredIslands === 1 ? '' : 's'} found; mirrored islands bake the wrong side.`);
  }
  return { overlappingAreaPct, mirroredIslands, warnings };
}
