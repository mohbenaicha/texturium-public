// Engine R10 outlines: the mesh edges whose two faces turn more than 60 degrees apart. Pure.
import { Vector3, type BufferGeometry } from 'three';

const SHARP_COSINE = Math.cos((60 * Math.PI) / 180);
const MERGE_PRECISION = 10_000; // positions equal to 1e-4 are one vertex, so UV and normal seams do not open the mesh

// The sharp edges as line segment positions (six numbers per edge). An edge of a single face is not sharp.
export function findSharpEdges(geometry: BufferGeometry): Float32Array {
  const positions = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const cornerCount = index ? index.count : (positions?.count ?? 0);
  const waiting = new Map<string, Vector3 | null>(); // edge -> its first face's normal; null once a second face has been seen
  const segments: number[] = [];
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const;
  const side = new Vector3();
  for (let first = 0; first + 2 < cornerCount; first += 3) {
    const keys = corners.map((corner, i) => {
      corner.fromBufferAttribute(positions!, index ? index.getX(first + i) : first + i);
      return `${Math.round(corner.x * MERGE_PRECISION)},${Math.round(corner.y * MERGE_PRECISION)},${Math.round(corner.z * MERGE_PRECISION)}`;
    });
    const normal = new Vector3().subVectors(corners[1], corners[0]).cross(side.subVectors(corners[2], corners[0]));
    if (normal.lengthSq() === 0) continue; // a degenerate face has no direction
    normal.normalize();
    for (let i = 0; i < 3; i += 1) {
      const next = (i + 1) % 3;
      const key = keys[i]! < keys[next]! ? `${keys[i]}|${keys[next]}` : `${keys[next]}|${keys[i]}`;
      const other = waiting.get(key);
      if (other === undefined) {
        waiting.set(key, normal);
        continue;
      }
      if (other !== null && other.dot(normal) < SHARP_COSINE) segments.push(...corners[i]!.toArray(), ...corners[next]!.toArray());
      waiting.set(key, null);
    }
  }
  return new Float32Array(segments);
}
