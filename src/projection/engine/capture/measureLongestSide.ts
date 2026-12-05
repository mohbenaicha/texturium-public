import { Box3, Vector3, type BufferAttribute, type BufferGeometry } from 'three';

// The longest side of the model's bounding box, the scale for outline depth steps and the view-mark grid.
export function measureLongestSide(geometry: BufferGeometry): number {
  const positions = geometry.getAttribute('position') as BufferAttribute | undefined;
  if (!positions) return 0;
  const size = new Box3().setFromBufferAttribute(positions).getSize(new Vector3());
  return Math.max(size.x, size.y, size.z);
}
