import { withTopology, type EditableMesh, type VertexAttribute } from './editableMesh';
import { hiddenElementsOf } from './hiddenElements';

export interface MergeReport {
  weldedPositions: number; // vertices moved onto a shared position
  mergedVertices: number; // vertices removed because an identical one took their place
  keptAsSeams: number; // vertices left apart at a shared position (UV or normal differs)
  removedTriangles: number;
}

export type MergeOutcome = { ok: true; mesh: EditableMesh; report: MergeReport; keptTriangles: Int32Array } | { ok: false; reason: 'would-empty-mesh' }; // keptTriangles: the old triangle behind each new one

const UV_TOLERANCE = 1e-5;
const NORMAL_DOT = 0.999; // about 2.5 degrees

export function describeMerge(report: MergeReport): string {
  if (report.weldedPositions === 0 && report.removedTriangles === 0) return 'Nothing to merge.';
  return `Welded ${report.weldedPositions} vertices (${report.mergedVertices} merged, ${report.keptAsSeams} kept as seams), removed ${report.removedTriangles} triangles.`;
}

function selectVerticesInScope(mesh: EditableMesh, scope: ReadonlySet<number> | 'all-visible'): Uint8Array {
  const hidden = hiddenElementsOf(mesh);
  const inScope = new Uint8Array(mesh.weldId.length);
  for (let v = 0; v < inScope.length; v += 1) {
    const element = mesh.elementOfVertex[v]!;
    if (element < 0 || hidden.has(element)) continue;
    if (scope === 'all-visible' || scope.has(element)) inScope[v] = 1;
  }
  return inScope;
}

// Visiting vertices in index order, each unclaimed one claims every unclaimed in-scope vertex within the distance of itself (no chains).
function clusterVertices(position: Float32Array, inScope: Uint8Array, distance: number, radius: number): { clusterOf: Int32Array; members: number[][] } {
  const count = inScope.length;
  const cell = Math.max(distance, radius * 1e-6);
  const cellOf = (value: number): number => Math.floor(value / cell);
  const grid = new Map<string, number[]>();
  const keyOf = (x: number, y: number, z: number): string => `${x},${y},${z}`;
  for (let v = 0; v < count; v += 1) {
    if (!inScope[v]) continue;
    const key = keyOf(cellOf(position[v * 3]!), cellOf(position[v * 3 + 1]!), cellOf(position[v * 3 + 2]!));
    const bucket = grid.get(key);
    if (bucket) bucket.push(v);
    else grid.set(key, [v]);
  }
  const clusterOf = new Int32Array(count).fill(-1);
  const members: number[][] = [];
  const limit = distance * distance;
  for (let v = 0; v < count; v += 1) {
    if (!inScope[v] || clusterOf[v]! >= 0) continue;
    const id = members.length;
    const cluster = [v];
    clusterOf[v] = id;
    const px = position[v * 3]!;
    const py = position[v * 3 + 1]!;
    const pz = position[v * 3 + 2]!;
    const cx = cellOf(px);
    const cy = cellOf(py);
    const cz = cellOf(pz);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dz = -1; dz <= 1; dz += 1) {
          for (const other of grid.get(keyOf(cx + dx, cy + dy, cz + dz)) ?? []) {
            if (clusterOf[other]! >= 0) continue;
            const ex = position[other * 3]! - px;
            const ey = position[other * 3 + 1]! - py;
            const ez = position[other * 3 + 2]! - pz;
            if (ex * ex + ey * ey + ez * ez > limit) continue;
            clusterOf[other] = id;
            cluster.push(other);
          }
        }
      }
    }
    members.push(cluster);
  }
  return { clusterOf, members };
}

function uvAttributes(mesh: EditableMesh): VertexAttribute[] {
  return [...mesh.attributes.entries()].filter(([name]) => /^uv\d*$/.test(name)).map(([, attribute]) => attribute);
}

function canFuse(a: number, b: number, uvs: VertexAttribute[], normal: VertexAttribute | undefined): boolean {
  for (const { array, itemSize } of uvs) {
    for (let k = 0; k < itemSize; k += 1) if (Math.abs(array[a * itemSize + k]! - array[b * itemSize + k]!) > UV_TOLERANCE) return false;
  }
  if (!normal) return true;
  const n = normal.array;
  const la = Math.hypot(n[a * 3]!, n[a * 3 + 1]!, n[a * 3 + 2]!) || 1;
  const lb = Math.hypot(n[b * 3]!, n[b * 3 + 1]!, n[b * 3 + 2]!) || 1;
  return (n[a * 3]! * n[b * 3]! + n[a * 3 + 1]! * n[b * 3 + 1]! + n[a * 3 + 2]! * n[b * 3 + 2]!) / (la * lb) > NORMAL_DOT;
}

/** R19-R22: snaps close vertices together, fuses those whose UVs and normals agree, keeps the others as seams, drops collapsed triangles. */
export function weldByDistance(mesh: EditableMesh, scope: ReadonlySet<number> | 'all-visible', distance: number): MergeOutcome {
  const position = mesh.attributes.get('position')!.array;
  const normal = mesh.attributes.get('normal');
  const uvs = uvAttributes(mesh);
  const { clusterOf, members } = clusterVertices(position, selectVerticesInScope(mesh, scope), distance, mesh.radius);
  const report: MergeReport = { weldedPositions: 0, mergedVertices: 0, keptAsSeams: 0, removedTriangles: 0 };

  // Groups of mergeable vertices inside each cluster of two or more; groupOf[v] = the vertex that stands for v.
  const standIn = Int32Array.from({ length: clusterOf.length }, (_, v) => v);
  const centroid = new Map<number, [number, number, number]>();
  let moved = false; // some vertex is snapped to a position other than its own
  members.forEach((cluster, id) => {
    if (cluster.length < 2) return;
    report.weldedPositions += cluster.length;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (const v of cluster) {
      sx += position[v * 3]!;
      sy += position[v * 3 + 1]!;
      sz += position[v * 3 + 2]!;
    }
    const point: [number, number, number] = [sx / cluster.length, sy / cluster.length, sz / cluster.length];
    centroid.set(id, point);
    if (!moved) moved = cluster.some((v) => Math.abs(position[v * 3]! - point[0]) + Math.abs(position[v * 3 + 1]! - point[1]) + Math.abs(position[v * 3 + 2]! - point[2]) > mesh.radius * 1e-9);
    const leaders: number[] = [];
    for (const v of cluster) {
      const leader = leaders.find((candidate) => canFuse(candidate, v, uvs, normal));
      if (leader === undefined) leaders.push(v);
      else {
        standIn[v] = leader;
        report.mergedVertices += 1;
      }
    }
    report.keptAsSeams += leaders.length - 1;
  });

  const keptTriangles: number[] = [];
  const triangleCount = mesh.index.length / 3;
  for (let t = 0; t < triangleCount; t += 1) {
    const corners = [mesh.index[t * 3]!, mesh.index[t * 3 + 1]!, mesh.index[t * 3 + 2]!];
    const clusters = corners.map((v) => (members[clusterOf[v]!]?.length ?? 0) >= 2 ? clusterOf[v]! : -1 - v);
    if (clusters[0] === clusters[1] || clusters[1] === clusters[2] || clusters[0] === clusters[2]) report.removedTriangles += 1;
    else keptTriangles.push(t);
  }
  if (keptTriangles.length === 0) return { ok: false, reason: 'would-empty-mesh' };
  if (!moved && report.mergedVertices === 0 && report.removedTriangles === 0) {
    const untouched: MergeReport = { weldedPositions: 0, mergedVertices: 0, keptAsSeams: 0, removedTriangles: 0 }; // coincident seam twins only: nothing changes
    return { ok: true, mesh, report: untouched, keptTriangles: Int32Array.from({ length: triangleCount }, (_, t) => t) };
  }

  // New vertex numbering: only the vertices a kept triangle uses, each stand-in once.
  const newId = new Int32Array(clusterOf.length).fill(-1);
  const sources: number[] = [];
  const index = new Uint32Array(keptTriangles.length * 3);
  keptTriangles.forEach((t, i) => {
    for (let k = 0; k < 3; k += 1) {
      const leader = standIn[mesh.index[t * 3 + k]!]!;
      if (newId[leader]! < 0) {
        newId[leader] = sources.length;
        sources.push(leader);
      }
      index[i * 3 + k] = newId[leader]!;
    }
  });
  const attributes = new Map<string, VertexAttribute>();
  for (const [name, { array, itemSize }] of mesh.attributes) {
    const next = new Float32Array(sources.length * itemSize);
    sources.forEach((v, n) => next.set(array.subarray(v * itemSize, v * itemSize + itemSize), n * itemSize));
    attributes.set(name, { array: next, itemSize });
  }
  const nextPosition = attributes.get('position')!.array;
  const nextNormal = attributes.get('normal')?.array;
  const fusedNormals = new Map<number, [number, number, number]>();
  for (let v = 0; v < standIn.length; v += 1) {
    if (standIn[v] === v || !normal) continue;
    const sum = fusedNormals.get(standIn[v]!) ?? [normal.array[standIn[v]! * 3]!, normal.array[standIn[v]! * 3 + 1]!, normal.array[standIn[v]! * 3 + 2]!];
    sum[0] += normal.array[v * 3]!;
    sum[1] += normal.array[v * 3 + 1]!;
    sum[2] += normal.array[v * 3 + 2]!;
    fusedNormals.set(standIn[v]!, sum);
  }
  sources.forEach((v, n) => {
    const point = centroid.get(clusterOf[v]!);
    if (point) nextPosition.set(point, n * 3);
    const sum = fusedNormals.get(v);
    if (sum && nextNormal) {
      const length = Math.hypot(sum[0], sum[1], sum[2]) || 1;
      nextNormal.set([sum[0] / length, sum[1] / length, sum[2] / length], n * 3);
    }
  });
  const hidden = Uint8Array.from(keptTriangles, (t) => mesh.hidden[t]!);
  return { ok: true, mesh: withTopology({ meshOrdinal: mesh.meshOrdinal, attributes, index, hidden, radius: mesh.radius }), report, keptTriangles: Int32Array.from(keptTriangles) };
}
