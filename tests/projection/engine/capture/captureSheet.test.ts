import { BufferAttribute, BufferGeometry, Vector3, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { captureSheet } from '../../../../src/projection/engine/capture/captureSheet';
import { captureSnapshots } from '../../../../src/projection/engine/capture/captureSnapshots';
import { fitSheet } from '../../../../src/projection/engine/capture/layout/fitSheet';
import type { LoadedModel } from '../../../../src/projection/engine/model/modelTypes';
import type { RigCameraRecord } from '../../../../src/projection/engine/rig/rigTypes';

const renderer = { capabilities: { maxTextureSize: 8192 } } as unknown as WebGLRenderer;
const camera = { id: 'core-0', name: 'Front' } as unknown as RigCameraRecord;
const fit = fitSheet([{ w: 0.5, h: 0.5 }], [{ width: 1024, height: 1024 }], 512)!;

function modelWith(uvSource: LoadedModel['meshRecord']['uvSource']): LoadedModel {
  const geometry = new BufferGeometry();
  if (uvSource !== 'none') geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1]), 2));
  return { geometry, meshRecord: { id: 'm', name: 'm', vertexCount: 0, triangleCount: 0, uvSource }, bounds: { center: new Vector3(), radius: 1 } };
}

describe('captureSheet', () => {
  it('custom R11 refuses a model without UVs before any rendering', async () => {
    const result = await captureSheet(renderer, modelWith('none'), { cameras: [camera], trims: [{ x: 0, y: 0, w: 0.5, h: 0.5 }], fit, kind: 'core', imageIndex: 0 });
    expect(!result.ok && result.error.code).toBe('no-uvs');
  });

  it('custom R11 refuses a sheet whose render canvas is larger than the GPU allows', async () => {
    const small = { capabilities: { maxTextureSize: 256 } } as unknown as WebGLRenderer;
    const result = await captureSheet(small, modelWith('file'), { cameras: [camera], trims: [{ x: 0, y: 0, w: 0.5, h: 0.5 }], fit, kind: 'core', imageIndex: 0 });
    expect(!result.ok && result.error.code).toBe('atlas-size-unsupported');
  });

  it('custom R11 refuses a sheet whose tiles do not match its cameras', async () => {
    const result = await captureSheet(renderer, modelWith('file'), { cameras: [camera, camera], trims: [{ x: 0, y: 0, w: 0.5, h: 0.5 }], fit, kind: 'core', imageIndex: 0 });
    expect(!result.ok && result.error.code).toBe('internal');
  });
});

describe('captureSnapshots', () => {
  it('custom R3 refuses a model without UVs', async () => {
    const result = await captureSnapshots(renderer, modelWith('none'), [camera], 256);
    expect(!result.ok && result.error.code).toBe('no-uvs');
  });

  it('custom R3 refuses a snapshot side the GPU cannot draw', async () => {
    const result = await captureSnapshots(renderer, modelWith('file'), [camera], 0);
    expect(!result.ok && result.error.code).toBe('atlas-size-unsupported');
  });
});
