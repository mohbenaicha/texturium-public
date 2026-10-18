import { BufferGeometry, Vector3, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import type { LoadedModel } from '../../../../src/projection/engine/model/modelTypes';
import { chooseCameras } from '../../../../src/projection/engine/rig/chooseCameras';
import { DEFAULT_SELECTION_OPTIONS } from '../../../../src/projection/engine/rig/rigTypes';

describe('chooseCameras', () => {
  it('R45 refuses a model without UVs before any rendering', () => {
    const model: LoadedModel = {
      geometry: new BufferGeometry(),
      meshRecord: { id: 'm', name: 'm', vertexCount: 0, triangleCount: 0, uvSource: 'none' },
      bounds: { center: new Vector3(), radius: 1 },
    };
    const neverUsed = null as unknown as WebGLRenderer;
    const result = chooseCameras(neverUsed, model, DEFAULT_SELECTION_OPTIONS);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('no-uvs');
  });
});
