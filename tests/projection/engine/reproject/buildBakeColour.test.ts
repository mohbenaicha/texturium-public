import { beforeEach, describe, expect, it, vi } from 'vitest';
import { accumulateAuxBase } from '../../../../src/projection/engine/reproject/accumulateAuxBase';
import { buildBakeColour } from '../../../../src/projection/engine/reproject/buildBakeColour';
import { uploadCoreAtlas } from '../../../../src/projection/engine/reproject/uploadCoreAtlas';

vi.mock('../../../../src/projection/engine/reproject/accumulateAuxBase', () => ({ accumulateAuxBase: vi.fn() }));
vi.mock('../../../../src/projection/engine/reproject/uploadCoreAtlas', () => ({ uploadCoreAtlas: vi.fn() }));

const atlasDispose = vi.fn();
const auxDispose = vi.fn();
const untrack = vi.fn();

function createInput(cameraCount: number, maxTextureSize = 16384, colorSizePx = 512) {
  return {
    renderer: { capabilities: { maxTextureSize } },
    geometry: {},
    cameras: Array.from({ length: cameraCount }, (_, index) => ({ id: `c${index}` })),
    atlases: [],
    images: { sizes: [{ width: 10, height: 10 }], open: vi.fn() },
    core: { coreAtlas: 'resident atlas', colorSizePx, depth: 'depth' },
    residentAuxBase: 'resident aux',
    ledger: { untrack },
  } as never;
}

const upscaled = { sizes: [{ width: 20, height: 20 }], open: vi.fn() } as never;
const asked = () => ({ side: vi.mocked(uploadCoreAtlas).mock.calls[0]?.[4], name: vi.mocked(uploadCoreAtlas).mock.calls[0]?.[7], aux: (vi.mocked(accumulateAuxBase).mock.calls[0]?.[7] as { sizePx: number } | undefined)?.sizePx });

describe('buildBakeColour (upscale R10, R11; engine R30)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(uploadCoreAtlas).mockResolvedValue({ ok: true, value: { image: { width: 1024 }, dispose: atlasDispose } } as never);
    vi.mocked(accumulateAuxBase).mockResolvedValue({ ok: true, value: { target: { texture: 'large aux' }, dispose: auxDispose } } as never);
  });

  it('TestR10_without_new_images_the_resident_layers_are_used', async () => {
    const built = await buildBakeColour(createInput(8), 2048, undefined, {});
    if (!built.ok) throw new Error('failed');
    expect(built.value.core).toMatchObject({ coreAtlas: 'resident atlas' });
    expect(built.value.auxBase).toBe('resident aux');
    expect(uploadCoreAtlas).not.toHaveBeenCalled();
    expect(accumulateAuxBase).not.toHaveBeenCalled();
  });

  it('TestR10_new_images_give_temporary_layers_and_close_up_base_that_dispose_frees', async () => {
    const built = await buildBakeColour(createInput(8), 4096, upscaled, {});
    if (!built.ok) throw new Error('failed');
    expect(built.value.core).toMatchObject({ colorSizePx: 1024, depth: 'depth' });
    expect(built.value.auxBase).toBe('large aux');
    expect(asked()).toEqual({ side: 4096, name: 'core atlas (transient)', aux: 4096 });
    built.value.dispose();
    expect(atlasDispose).toHaveBeenCalledOnce();
    expect(auxDispose).toHaveBeenCalledOnce();
    expect(untrack).toHaveBeenCalledWith('core atlas (transient)');
  });

  it('TestR11_the_layers_side_is_at_least_the_resident_side_and_within_the_gpu', async () => {
    await buildBakeColour(createInput(6, 16384, 2048), 1024, upscaled, {});
    expect(asked().side).toBe(2048);
    vi.clearAllMocks();
    vi.mocked(uploadCoreAtlas).mockResolvedValue({ ok: true, value: { image: { width: 4096 }, dispose: atlasDispose } } as never);
    await buildBakeColour(createInput(6, 4096), 8192, upscaled, {});
    expect(asked().side).toBe(4096);
  });

  it('TestR11_the_close_up_base_is_between_2048_and_4096', async () => {
    await buildBakeColour(createInput(8), 1024, upscaled, {});
    expect(asked().aux).toBe(2048);
    vi.mocked(accumulateAuxBase).mockClear();
    await buildBakeColour(createInput(8), 8192, upscaled, {});
    expect(asked().aux).toBe(4096);
  });

  it('TestR10_a_close_up_base_that_cannot_be_built_frees_the_temporary_layers', async () => {
    const failure = { ok: false, error: { code: 'internal', message: 'no' } } as const;
    vi.mocked(accumulateAuxBase).mockResolvedValue(failure);
    await expect(buildBakeColour(createInput(8), 4096, upscaled, {})).resolves.toBe(failure);
    expect(atlasDispose).toHaveBeenCalledOnce();
    vi.mocked(accumulateAuxBase).mockRejectedValue(new Error('lost'));
    await expect(buildBakeColour(createInput(8), 4096, upscaled, {})).rejects.toThrow('lost');
    expect(atlasDispose).toHaveBeenCalledTimes(2);
  });

  it('TestR10_images_that_are_not_the_sets_are_refused', async () => {
    const built = await buildBakeColour(createInput(6), 4096, { sizes: [], open: vi.fn() } as never, {});
    expect(built.ok).toBe(false);
    expect(uploadCoreAtlas).not.toHaveBeenCalled();
  });
});
