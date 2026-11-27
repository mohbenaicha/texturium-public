import type { WebGLRenderer } from 'three';
import { BufferGeometry, Color, DataArrayTexture, DataTexture, Texture, type IUniform } from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import type { CoreResources } from '../../../../src/projection/engine/reproject/buildCoreResources';
import { sourceFromBitmap } from '../../../../src/projection/engine/reproject/imageSource';
import { buildSessionGpu, createOrRefreshLiveMaterial, type SessionGpu } from '../../../../src/projection/engine/session/buildSessionResources';
import { createAtlasRecord } from '../../../support/atlasFixture';
import { createCameraRecord } from '../../../support/fakeRenderer';

const { coreDispose, brushDispose } = vi.hoisted(() => ({ coreDispose: vi.fn(), brushDispose: vi.fn() }));

vi.mock('../../../../src/projection/engine/reproject/buildCoreResources', () => ({
  buildCoreResources: async () => ({ ok: true, value: { mapSizePx: 512, dispose: coreDispose } }),
}));
vi.mock('../../../../src/projection/engine/weights/brushMaps', async (importOriginal) => ({
  ...(await importOriginal<object>()), // the live material reads MAX_GAIN from here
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

// What a rebuild does to the material the viewport already holds (P3 step 3 changes how the uniforms to copy are chosen).
describe('createOrRefreshLiveMaterial on a rebuild', () => {
  const cutCos: IUniform<number> = { value: 0.5 };

  function fakeGpu(mapSizePx: number, colorSizePx: number, cameraZ: number): SessionGpu {
    const core: CoreResources = {
      coreAtlas: new DataArrayTexture(),
      depth: new DataArrayTexture(),
      reach: new DataArrayTexture(),
      mapSizePx,
      colorSizePx,
      cameras: Array.from({ length: 6 }, (_, i) => ({ ...createCameraRecord(`core-${i}`), position: [0, 0, cameraZ] as [number, number, number] })),
      cutCos,
      dispose: () => undefined,
    };
    return { core, brush: { texture: new Texture() }, aux: { target: { texture: new Texture() } } } as unknown as SessionGpu;
  }

  const valueOf = (uniforms: Record<string, IUniform>, name: string): unknown => uniforms[name]!.value;

  // What the session writes on the live material; none of it comes from the GPU set.
  function writeSessionState(uniforms: Record<string, IUniform>): Record<string, unknown> {
    (valueOf(uniforms, 'uLayerValue') as number[])[2] = 0.8;
    uniforms['uUnderlay']!.value = new DataTexture();
    uniforms['uMaskOpacity']!.value = 0.5;
    uniforms['uExistingMode']!.value = 2;
    uniforms['uExisting']!.value = new DataTexture();
    uniforms['uExistingLabels']!.value = new DataTexture();
    (valueOf(uniforms, 'uExistingPalette') as Color[])[1]!.set('#ff0000');
    return Object.fromEntries(['uLayerValue', 'uUnderlay', 'uMaskOpacity', 'uExistingMode', 'uExisting', 'uExistingLabels', 'uExistingPalette'].map((name) => [name, valueOf(uniforms, name)]));
  }

  it('engine R38 keeps the same material, uniform objects and blend define (the viewport and the weight preview hold them)', () => {
    const material = createOrRefreshLiveMaterial(fakeGpu(512, 1024, 3), undefined, 'hard');
    const before = new Map(Object.entries(material.uniforms));

    const refreshed = createOrRefreshLiveMaterial(fakeGpu(256, 512, 4), material, 'hard');

    expect(refreshed).toBe(material);
    expect(Object.keys(refreshed.uniforms)).toEqual([...before.keys()]);
    for (const [name, uniform] of before) expect(refreshed.uniforms[name], name).toBe(uniform);
    expect(refreshed.defines).toEqual({ HARD_BLEND: 1 });
    material.dispose();
  });

  it('engine R38 points every uniform that comes from the GPU set at the new set', () => {
    const material = createOrRefreshLiveMaterial(fakeGpu(512, 1024, 3));
    const next = fakeGpu(256, 512, 4);

    createOrRefreshLiveMaterial(next, material);

    const { uniforms } = material;
    expect(valueOf(uniforms, 'uCoreAtlas')).toBe(next.core.coreAtlas);
    expect(valueOf(uniforms, 'uDepth')).toBe(next.core.depth);
    expect(valueOf(uniforms, 'uReach')).toBe(next.core.reach);
    expect(valueOf(uniforms, 'uAuxBase')).toBe(next.aux.target.texture);
    expect(valueOf(uniforms, 'uBrush')).toBe(next.brush.texture);
    expect(valueOf(uniforms, 'uColorSize')).toBe(512);
    expect(valueOf(uniforms, 'uMapSize')).toBe(256);
    const expected = createOrRefreshLiveMaterial(next);
    for (const name of ['uRmax', 'uTaper', 'uPos', 'uRight', 'uUp', 'uFwd', 'uHalf', 'uNear', 'uFar']) expect(valueOf(uniforms, name), name).toEqual(valueOf(expected.uniforms, name));
    expect(uniforms['uCutCos']).toBe(cutCos); // R55: still the one shared object
    expect(cutCos.value).toBe(0.5);
    expected.dispose();
    material.dispose();
  });

  it('engine R38 R57, mask-mode R9 leaves the layer values, underlay, mask opacity and existing view of the session as they were', () => {
    const material = createOrRefreshLiveMaterial(fakeGpu(512, 1024, 3), undefined, 'hard');
    const written = writeSessionState(material.uniforms);

    createOrRefreshLiveMaterial(fakeGpu(256, 512, 4), material, 'hard');

    for (const [name, value] of Object.entries(written)) expect(valueOf(material.uniforms, name), name).toBe(value);
    expect((valueOf(material.uniforms, 'uLayerValue') as number[])[2]).toBe(0.8);
    expect(valueOf(material.uniforms, 'uMaskOpacity')).toBe(0.5);
    expect((valueOf(material.uniforms, 'uExistingPalette') as Color[])[1]!.getHexString()).toBe('ff0000');
    material.dispose();
  });

  // Every uniform whose value comes from the GPU set. uCutCos is not scrambled: it is the one object shared with the session (R55).
  const GPU_SET_NAMES = ['uDepth', 'uReach', 'uPos', 'uRight', 'uUp', 'uFwd', 'uHalf', 'uNear', 'uFar', 'uTol', 'uSlope', 'uMapSize', 'uUseReach', 'uTaper', 'uCoreAtlas', 'uColorSize', 'uAuxBase', 'uBrush', 'uRmax'];

  it('engine R38 writes every GPU-set uniform again, whatever it held before', () => {
    const material = createOrRefreshLiveMaterial(fakeGpu(512, 1024, 3));
    for (const name of GPU_SET_NAMES) material.uniforms[name]!.value = 'stale';
    const next = fakeGpu(256, 512, 4);

    createOrRefreshLiveMaterial(next, material);

    const expected = createOrRefreshLiveMaterial(next);
    for (const name of GPU_SET_NAMES) expect(valueOf(material.uniforms, name), name).toEqual(valueOf(expected.uniforms, name));
    expected.dispose();
    material.dispose();
  });

  it('engine R38 adds a GPU-set uniform that the existing material lacks', () => {
    const material = createOrRefreshLiveMaterial(fakeGpu(512, 1024, 3));
    delete material.uniforms['uBrush'];
    delete material.uniforms['uDepth'];
    const next = fakeGpu(256, 512, 4);

    createOrRefreshLiveMaterial(next, material);

    expect(valueOf(material.uniforms, 'uBrush')).toBe(next.brush.texture);
    expect(valueOf(material.uniforms, 'uDepth')).toBe(next.core.depth);
    material.dispose();
  });
});
