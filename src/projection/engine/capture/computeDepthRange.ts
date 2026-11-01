import type { BufferGeometry } from 'three';

// R10: the nearest and the farthest distance of the model's vertices from a camera, measured along its viewing direction (from `position` towards `target`).
export function computeDepthRange(geometry: BufferGeometry, camera: { position: readonly number[]; target: readonly number[] }): { near: number; far: number } {
  const [px = 0, py = 0, pz = 0] = camera.position;
  const [tx = 0, ty = 0, tz = 0] = camera.target;
  const length = Math.hypot(tx - px, ty - py, tz - pz) || 1;
  const forwardX = (tx - px) / length;
  const forwardY = (ty - py) / length;
  const forwardZ = (tz - pz) / length;
  const positions = geometry.getAttribute('position');
  let near = Infinity;
  let far = -Infinity;
  for (let index = 0; index < positions.count; index += 1) {
    const depth = (positions.getX(index) - px) * forwardX + (positions.getY(index) - py) * forwardY + (positions.getZ(index) - pz) * forwardZ;
    if (depth < near) near = depth;
    if (depth > far) far = depth;
  }
  return positions.count === 0 ? { near: 0, far: 0 } : { near, far };
}
