import { BufferAttribute, BufferGeometry, Vector3, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { captureAtlas } from '../../../../src/projection/engine/capture/captureAtlas';
import type { LoadedModel } from '../../../../src/projection/engine/model/modelTypes';
import type { SelectionResult } from '../../../../src/projection/engine/rig/rigTypes';

const renderer = { capabilities: { maxTextureSize: 8192 } } as unknown as WebGLRenderer;
const selection = { cameras: [], selection: { auxCameraIds: [] } } as unknown as SelectionResult;

function modelWith(uvSource: LoadedModel['meshRecord']['uvSource']): LoadedModel {
  const geometry = new BufferGeometry();
  if (uvSource !== 'none') geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1]), 2));
  return {
    geometry,
    meshRecord: { id: 'm', name: 'm', vertexCount: 0, triangleCount: 0, uvSource },
    bounds: { center: new Vector3(), radius: 1 },
  };
}

describe('captureAtlas', () => {
  it('R45 refuses a model without UVs before any rendering', async () => {
    const result = await captureAtlas(renderer, modelWith('none'), selection, 2048);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('no-uvs');
  });

  it('R9 refuses an atlas size below 1024, above 4096, above the GPU limit or not a whole number', async () => {
    const small = { capabilities: { maxTextureSize: 2048 } } as unknown as WebGLRenderer;
    const attempts: [WebGLRenderer, number][] = [[renderer, 512], [renderer, 5000], [small, 4096], [renderer, 2048.5]];
    for (const [r, size] of attempts) {
      const result = await captureAtlas(r, modelWith('file'), selection, size);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('atlas-size-unsupported');
    }
  });
});
