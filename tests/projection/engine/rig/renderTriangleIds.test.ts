import { BufferAttribute, BufferGeometry, OrthographicCamera, Vector3, type Camera, type Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { buildCandidates } from '../../../../src/projection/engine/rig/buildCandidates';
import { renderTriangleIds } from '../../../../src/projection/engine/rig/renderTriangleIds';
import { createFakeRenderer } from '../../../support/fakeRenderer';

function triangle(): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  return geometry;
}

describe('renderTriangleIds', () => {
  it('view-projection R1 renders each candidate with its own view camera, in order', () => {
    const { renderer } = createFakeRenderer();
    const cameras: Camera[] = [];
    renderer.render = ((_scene: Scene, camera: Camera) => void cameras.push(camera)) as typeof renderer.render;
    const candidates = buildCandidates({ center: new Vector3(), radius: 1 }, false).slice(0, 2);
    expect(renderTriangleIds(renderer, triangle(), candidates, 4).ok).toBe(true);
    expect(cameras).toHaveLength(2);
    candidates.forEach((candidate, i) => {
      const camera = cameras[i] as OrthographicCamera;
      expect(camera).toBeInstanceOf(OrthographicCamera);
      expect(camera.position.distanceTo(candidate.position)).toBeCloseTo(0, 12);
      expect(camera.getWorldDirection(new Vector3()).distanceTo(candidate.direction.clone().negate())).toBeCloseTo(0, 12);
      expect([camera.right, camera.top, camera.near, camera.far]).toEqual([candidate.half, candidate.half, candidate.near, candidate.far]);
    });
  });
});
