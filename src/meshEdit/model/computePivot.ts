import { Vector3 } from 'three';
import type { TransformTarget } from './transformElements';

/** R17: the centre of the bounding box of the selected vertices, in world space; null when nothing is selected. */
export function computePivot(targets: readonly TransformTarget[]): Vector3 | null {
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  const point = new Vector3();
  for (const { mesh, world, vertices } of targets) {
    const position = mesh.attributes.get('position')!.array;
    for (const v of vertices) {
      point.set(position[v * 3]!, position[v * 3 + 1]!, position[v * 3 + 2]!).applyMatrix4(world);
      min.min(point);
      max.max(point);
    }
  }
  return Number.isFinite(min.x) ? min.add(max).multiplyScalar(0.5) : null;
}
