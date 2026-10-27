import { PerspectiveCamera, type Material } from 'three';
import { vi } from 'vitest';
import type { ModeViewport } from '../../../src/projection/mode/modeSession';
import { createFakeViewportHandle, type FakeViewportHandle } from './fakeViewportHandle';

// Stands in for the viewport in mode view tests: the fake handle, a real camera (looking at the origin), and recorded material calls.
export interface FakeViewport extends ModeViewport {
  readonly handle: FakeViewportHandle;
  readonly camera: PerspectiveCamera;
  readonly projectionMaterials: (Material | null)[]; // every argument of setProjectionMaterial, in order
  lookFrom(x: number, y: number, z: number): void; // puts the camera there, looking at the origin
}

export function createFakeViewport(): FakeViewport {
  const camera = new PerspectiveCamera();
  const projectionMaterials: (Material | null)[] = [];
  const viewport: FakeViewport = {
    handle: createFakeViewportHandle(),
    camera,
    projectionMaterials,
    setProjectionMaterial: (material) => void projectionMaterials.push(material),
    flashMaterial: vi.fn(() => Promise.resolve()),
    invalidate: vi.fn(),
    lookFrom(x, y, z) {
      camera.position.set(x, y, z);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
    },
  };
  viewport.lookFrom(0, 0, 5); // looks down -z: the way layer 1 of the six core cameras looks
  return viewport;
}
