import type { WebGLRenderer } from 'three';
import { BufferGeometry } from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import { sourceFromBitmap } from '../../../../src/projection/engine/reproject/imageSource';
import { buildSessionGpu } from '../../../../src/projection/engine/session/buildSessionResources';
import { createAtlasRecord } from '../../../support/atlasFixture';

const { coreDispose, brushDispose } = vi.hoisted(() => ({ coreDispose: vi.fn(), brushDispose: vi.fn() }));

vi.mock('../../../../src/projection/engine/reproject/buildCoreResources', () => ({
  buildCoreResources: async () => ({ ok: true, value: { mapSizePx: 512, dispose: coreDispose } }),
}));
vi.mock('../../../../src/projection/engine/weights/brushMaps', () => ({
  createBrushMaps: () => ({
    ok: true,
    value: {
      mapSizePx: 512,
      writeTile: () => {
        throw new Error('upload failed');
      },
      dispose: brushDispose,
    },
  }),
}));

describe('buildSessionGpu', () => {
  beforeEach(() => {
    coreDispose.mockClear();
    brushDispose.mockClear();
  });

  it('R35 a stored brush tile that cannot be uploaded returns an internal error and releases the core and brush resources', async () => {
    const result = await buildSessionGpu(
      {} as WebGLRenderer,
      { geometry: new BufferGeometry(), cameras: [], images: sourceFromBitmap({ width: 64, height: 64 } as ImageBitmap), atlases: [createAtlasRecord([820, 820, 820, 820, 820, 820], 2048)], brushTiles: [{ layerIndex: 0, tx: 0, ty: 0, size: 64, halfFloats: new Uint16Array(64 * 64) }], cutCos: { value: 0 } },
      new AllocationLedger(),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('internal');
    expect(coreDispose).toHaveBeenCalledTimes(1);
    expect(brushDispose).toHaveBeenCalledTimes(1);
  });
});
