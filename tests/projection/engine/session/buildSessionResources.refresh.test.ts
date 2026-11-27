import { Color, DataArrayTexture, Texture, Vector2 } from 'three';
import { describe, expect, it } from 'vitest';
import type { CoreResources } from '../../../../src/projection/engine/reproject/buildCoreResources';
import { createOrRefreshLiveMaterial, type SessionGpu } from '../../../../src/projection/engine/session/buildSessionResources';
import { createCameraRecord } from '../../../support/fakeRenderer';

function fakeGpu(): SessionGpu {
  const core: CoreResources = {
    coreAtlas: new DataArrayTexture(),
    depth: new DataArrayTexture(),
    reach: new DataArrayTexture(),
    mapSizePx: 512,
    colorSizePx: 1024,
    cameras: Array.from({ length: 6 }, (_, i) => createCameraRecord(`core-${i}`)),
    dispose: () => undefined,
  };
  return { core, brush: { texture: new Texture() }, aux: { target: { texture: new Texture() } } } as unknown as SessionGpu;
}

describe('createOrRefreshLiveMaterial and the uniforms that do not come from the GPU set', () => {
  it('engine R38 a rebuild leaves a changed non-GPU-set uniform as it was', () => {
    const material = createOrRefreshLiveMaterial(fakeGpu());
    const changed: Record<string, unknown> = {
      uSharp: 7,
      uAuxFade: new Vector2(0.1, 0.2),
      uExclusiveValue: 0.11,
      uExclusiveGain: 0.12,
      uMaxGain: 9,
      uBg: new Color(0x336699),
      uUnlit: 1,
    };
    for (const [name, value] of Object.entries(changed)) material.uniforms[name]!.value = value;

    createOrRefreshLiveMaterial(fakeGpu(), material);

    for (const [name, value] of Object.entries(changed)) expect(material.uniforms[name]!.value, name).toBe(value);
    material.dispose();
  });
});
