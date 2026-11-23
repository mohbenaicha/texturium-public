import type { BufferGeometry } from 'three';

export interface FillStats {
  meshTexels: number; // texels under the mesh (alpha above 127)
  coveredPct: number; // of those, already covered by a view
  filledPct: number; // filled by this call (surface neighbours plus the image push)
  unfilledPct: number; // still empty afterwards
  filledByVertexPct: number;
  filledByImagePct: number;
  weldedVertices: number;
}

const MESH_ALPHA = 127; // a texel is under the mesh when its alpha is above this
const WELD_TOLERANCE = 1e-5; // of the bounding radius
const MIN_DISTANCE_SQUARED = 1e-8;
const BARYCENTRIC_SLACK = 1e-4;
const MAX_IMAGE_PASSES = 512;

interface WeldedMesh {
  positions: number[]; // x, y, z per welded vertex
  weldedId: Int32Array; // welded vertex of every mesh vertex
}

// Vertices that sit at one point but were split by UV seams become one, so colour can cross chart borders.
function weldVertices(geometry: BufferGeometry): WeldedMesh {
  const source = geometry.getAttribute('position');
  geometry.computeBoundingSphere();
  const quantum = 1 / (geometry.boundingSphere!.radius * WELD_TOLERANCE);
  const idByKey = new Map<string, number>();
  const weldedId = new Int32Array(source.count);
  const positions: number[] = [];
  for (let v = 0; v < source.count; v += 1) {
    const key = `${Math.round(source.getX(v) * quantum)},${Math.round(source.getY(v) * quantum)},${Math.round(source.getZ(v) * quantum)}`;
    let id = idByKey.get(key);
    if (id === undefined) {
      id = positions.length / 3;
      idByKey.set(key, id);
      positions.push(source.getX(v), source.getY(v), source.getZ(v));
    }
    weldedId[v] = id;
  }
  return { positions, weldedId };
}

// 'average' (colour): the mean of the covered texels' colours. 'pick' (mask-mode R11): one existing colour, never a blend, so every texel stays
// an exact palette colour; each rule below says which one.
export type FillMode = 'average' | 'pick';

const packColour = (color: Uint8ClampedArray, texel: number): number => (color[texel * 4]! << 16) | (color[texel * 4 + 1]! << 8) | color[texel * 4 + 2]!;

// Each welded vertex takes the mean colour of the covered texels under its face corners (colours are averaged as stored), or in pick mode
// the colour most of those texels hold (ties: the lower packed RGB value).
function colourVerticesFromCoveredTexels(
  geometry: BufferGeometry,
  welded: WeldedMesh,
  sizePx: number,
  color: Uint8ClampedArray,
  covered: Uint8Array,
  mode: FillMode,
): { colours: Float32Array; has: Uint8Array } {
  const uv = geometry.getAttribute('uv');
  const index = geometry.index!;
  const vertexCount = welded.positions.length / 3;
  const sum = new Float32Array(vertexCount * 3);
  const count = new Int32Array(vertexCount);
  const votes: Map<number, number>[] = mode === 'pick' ? Array.from({ length: vertexCount }, () => new Map<number, number>()) : [];
  const clamp = (value: number): number => Math.min(sizePx - 1, Math.max(0, value));
  for (let corner = 0; corner < index.count; corner += 1) {
    const v = index.getX(corner);
    const texel = clamp(Math.floor(uv.getY(v) * sizePx)) * sizePx + clamp(Math.floor(uv.getX(v) * sizePx));
    if (!covered[texel]) continue;
    const p = welded.weldedId[v]!;
    if (mode === 'pick') {
      const packed = packColour(color, texel);
      votes[p]!.set(packed, (votes[p]!.get(packed) ?? 0) + 1);
      count[p]! += 1;
      continue;
    }
    for (let c = 0; c < 3; c += 1) sum[p * 3 + c]! += color[texel * 4 + c]!;
    count[p]! += 1;
  }
  if (mode === 'pick') {
    const picked = new Float32Array(vertexCount * 3);
    const hasPicked = new Uint8Array(vertexCount);
    for (let p = 0; p < vertexCount; p += 1) {
      let best = -1;
      let bestVotes = 0;
      for (const [packed, n] of votes[p]!) if (n > bestVotes || (n === bestVotes && packed < best)) [best, bestVotes] = [packed, n];
      if (bestVotes === 0) continue;
      picked.set([(best >> 16) & 255, (best >> 8) & 255, best & 255], p * 3);
      hasPicked[p] = 1;
    }
    return { colours: picked, has: hasPicked };
  }
  const colours = new Float32Array(vertexCount * 3);
  const has = new Uint8Array(vertexCount);
  for (let p = 0; p < vertexCount; p += 1) {
    if (count[p] === 0) continue;
    for (let c = 0; c < 3; c += 1) colours[p * 3 + c] = sum[p * 3 + c]! / count[p]!;
    has[p] = 1;
  }
  return { colours, has };
}

// Spreads colour along mesh edges to the vertices that have none, weighting neighbours by 1 / distance^2, until nothing changes.
// In pick mode an uncoloured vertex takes the colour of its nearest coloured neighbour instead (ties: the lower vertex id).
function propagateAlongEdges(geometry: BufferGeometry, welded: WeldedMesh, colours: Float32Array, has: Uint8Array, mode: FillMode): void {
  const index = geometry.index!;
  const vertexCount = welded.positions.length / 3;
  const neighbours: Set<number>[] = Array.from({ length: vertexCount }, () => new Set<number>());
  for (let face = 0; face < index.count / 3; face += 1) {
    for (let k = 0; k < 3; k += 1) {
      const a = welded.weldedId[index.getX(face * 3 + k)]!;
      const b = welded.weldedId[index.getX(face * 3 + ((k + 1) % 3))]!;
      if (a !== b) {
        neighbours[a]!.add(b);
        neighbours[b]!.add(a);
      }
    }
  }
  const distanceSquared = (a: number, b: number): number => {
    const dx = welded.positions[a * 3]! - welded.positions[b * 3]!;
    const dy = welded.positions[a * 3 + 1]! - welded.positions[b * 3 + 1]!;
    const dz = welded.positions[a * 3 + 2]! - welded.positions[b * 3 + 2]!;
    return dx * dx + dy * dy + dz * dz;
  };
  let pending: number[] = [];
  for (let p = 0; p < vertexCount; p += 1) if (!has[p]) pending.push(p);
  for (;;) {
    const reached: { p: number; rgb: [number, number, number] }[] = [];
    for (const p of pending) {
      if (mode === 'pick') {
        let nearest = -1;
        let nearestDistance = Number.POSITIVE_INFINITY;
        for (const n of [...neighbours[p]!].sort((a, b) => a - b)) {
          const d = has[n] ? distanceSquared(p, n) : Number.POSITIVE_INFINITY;
          if (d < nearestDistance) [nearest, nearestDistance] = [n, d];
        }
        if (nearest >= 0) reached.push({ p, rgb: [colours[nearest * 3]!, colours[nearest * 3 + 1]!, colours[nearest * 3 + 2]!] });
        continue;
      }
      let weightSum = 0;
      const rgb: [number, number, number] = [0, 0, 0];
      for (const n of neighbours[p]!) {
        if (!has[n]) continue;
        const weight = 1 / Math.max(distanceSquared(p, n), MIN_DISTANCE_SQUARED);
        weightSum += weight;
        for (let c = 0; c < 3; c += 1) rgb[c]! += colours[n * 3 + c]! * weight;
      }
      if (weightSum > 0) reached.push({ p, rgb: [rgb[0] / weightSum, rgb[1] / weightSum, rgb[2] / weightSum] });
    }
    if (reached.length === 0) break;
    for (const { p, rgb } of reached) {
      colours.set(rgb, p * 3);
      has[p] = 1;
    }
    pending = pending.filter((p) => !has[p]);
  }
}

// Rasterises each triangle in UV space and gives the uncovered texels the barycentric blend of the coloured vertices; in pick mode the
// colour of the nearest corner (the largest weight, ties: the first corner).
function writeBackByBarycentric(
  geometry: BufferGeometry,
  welded: WeldedMesh,
  sizePx: number,
  color: Uint8ClampedArray,
  covered: Uint8Array,
  colours: Float32Array,
  has: Uint8Array,
  mode: FillMode,
): Uint8Array {
  const uv = geometry.getAttribute('uv');
  const index = geometry.index!;
  const filled = new Uint8Array(sizePx * sizePx);
  for (let face = 0; face < index.count / 3; face += 1) {
    const corner = [0, 1, 2].map((k) => index.getX(face * 3 + k)) as [number, number, number];
    const [ax, ay, bx, by, cx, cy] = corner.flatMap((v) => [uv.getX(v) * sizePx, uv.getY(v) * sizePx]) as [number, number, number, number, number, number];
    const denominator = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(denominator) < 1e-9) continue;
    const p = corner.map((v) => welded.weldedId[v]!) as [number, number, number];
    if (!has[p[0]] && !has[p[1]] && !has[p[2]]) continue;
    const xFrom = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
    const xTo = Math.min(sizePx - 1, Math.ceil(Math.max(ax, bx, cx)));
    const yFrom = Math.max(0, Math.floor(Math.min(ay, by, cy)));
    const yTo = Math.min(sizePx - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = yFrom; y <= yTo; y += 1) {
      for (let x = xFrom; x <= xTo; x += 1) {
        const texel = y * sizePx + x;
        if (covered[texel] || filled[texel]) continue;
        const px = x + 0.5;
        const py = y + 0.5;
        const l0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / denominator;
        const l1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / denominator;
        const l2 = 1 - l0 - l1;
        if (l0 < -BARYCENTRIC_SLACK || l1 < -BARYCENTRIC_SLACK || l2 < -BARYCENTRIC_SLACK) continue;
        const weights = [l0, l1, l2].map((l, k) => (has[p[k]!] ? Math.max(l, BARYCENTRIC_SLACK) : 0));
        const total = weights[0]! + weights[1]! + weights[2]!;
        if (total <= 0) continue;
        if (mode === 'pick') {
          const nearest = p[weights[1]! > weights[0]! && weights[1]! >= weights[2]! ? 1 : weights[2]! > weights[0]! && weights[2]! > weights[1]! ? 2 : 0]!;
          color.set([colours[nearest * 3]!, colours[nearest * 3 + 1]!, colours[nearest * 3 + 2]!], texel * 4);
          filled[texel] = 1;
          continue;
        }
        for (let c = 0; c < 3; c += 1) {
          color[texel * 4 + c] = (colours[p[0] * 3 + c]! * weights[0]! + colours[p[1] * 3 + c]! * weights[1]! + colours[p[2] * 3 + c]! * weights[2]!) / total;
        }
        filled[texel] = 1;
      }
    }
  }
  return filled;
}

// Texels of faces whose vertices never got a colour (slivers) take the mean of their 8 image neighbours, a ring at a time; in pick mode
// the colour of the nearest of them (a side neighbour before a diagonal one, then the lower texel index).
function pushIntoLeftoverTexels(sizePx: number, color: Uint8ClampedArray, covered: Uint8Array, filled: Uint8Array, mode: FillMode): { pushed: number; remaining: number } {
  let remaining: number[] = [];
  for (let t = 0; t < sizePx * sizePx; t += 1) if (color[t * 4 + 3]! > MESH_ALPHA && !covered[t] && !filled[t]) remaining.push(t);
  const start = remaining.length;
  for (let pass = 0; pass < MAX_IMAGE_PASSES && remaining.length > 0; pass += 1) {
    const updates: { t: number; rgb: [number, number, number] }[] = [];
    for (const t of remaining) {
      const x = t % sizePx;
      const y = (t - x) / sizePx;
      let n = 0;
      const rgb: [number, number, number] = [0, 0, 0];
      let nearest = -1;
      let nearestDistance = Number.POSITIVE_INFINITY;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if ((dx === 0 && dy === 0) || nx < 0 || ny < 0 || nx >= sizePx || ny >= sizePx) continue;
          const u = ny * sizePx + nx;
          if (!covered[u] && !filled[u]) continue;
          if (mode === 'pick') {
            const d = dx * dx + dy * dy;
            if (d < nearestDistance || (d === nearestDistance && u < nearest)) [nearest, nearestDistance] = [u, d];
            continue;
          }
          n += 1;
          for (let c = 0; c < 3; c += 1) rgb[c]! += color[u * 4 + c]!;
        }
      }
      if (nearest >= 0) updates.push({ t, rgb: [color[nearest * 4]!, color[nearest * 4 + 1]!, color[nearest * 4 + 2]!] });
      else if (n > 0) updates.push({ t, rgb: [rgb[0] / n, rgb[1] / n, rgb[2] / n] });
    }
    if (updates.length === 0) break;
    for (const { t, rgb } of updates) {
      color.set(rgb, t * 4);
      filled[t] = 1;
    }
    remaining = remaining.filter((t) => !filled[t]);
  }
  return { pushed: start - remaining.length, remaining: remaining.length };
}

// R18: texels no view reached are filled from surface neighbours, not UV neighbours. `color` is RGBA (top row first, alpha above
// 127 marks a mesh texel) and is changed in place; `covered` marks the texels a view reached and is left alone.
// `filledOut`, when given, receives 1 for every texel this call wrote (engine R56: the bake reports them as touched).
export function fillUncoveredTexels(geometry: BufferGeometry, sizePx: number, color: Uint8ClampedArray, covered: Uint8Array, mode: FillMode = 'average', filledOut?: Uint8Array): FillStats {
  const welded = weldVertices(geometry);
  const { colours, has } = colourVerticesFromCoveredTexels(geometry, welded, sizePx, color, covered, mode);
  propagateAlongEdges(geometry, welded, colours, has, mode);
  const filled = writeBackByBarycentric(geometry, welded, sizePx, color, covered, colours, has, mode);
  const leftovers = pushIntoLeftoverTexels(sizePx, color, covered, filled, mode);
  filledOut?.set(filled);

  let meshTexels = 0;
  let coveredTexels = 0;
  let filledByVertex = 0;
  for (let t = 0; t < sizePx * sizePx; t += 1) {
    if (color[t * 4 + 3]! <= MESH_ALPHA) continue;
    meshTexels += 1;
    if (covered[t]) coveredTexels += 1;
  }
  for (let t = 0; t < filled.length; t += 1) if (filled[t]) filledByVertex += 1;
  filledByVertex -= leftovers.pushed;
  const pct = (count: number): number => (meshTexels > 0 ? (100 * count) / meshTexels : 0);
  return {
    meshTexels,
    coveredPct: pct(coveredTexels),
    filledPct: pct(filledByVertex + leftovers.pushed),
    unfilledPct: pct(leftovers.remaining),
    filledByVertexPct: pct(filledByVertex),
    filledByImagePct: pct(leftovers.pushed),
    weldedVertices: welded.positions.length / 3,
  };
}
