import { describe, expect, it, vi } from 'vitest';
import type { SetImages } from '../../../../src/projection/engine/reproject/imageSource';
import { bakeTexture } from '../../../../src/projection/engine/reproject/bakeTexture';
import { buildBakeColour } from '../../../../src/projection/engine/reproject/buildBakeColour';
import { ResidentGpuSet } from '../../../../src/projection/engine/session/residentGpuSet';

vi.mock('../../../../src/projection/engine/reproject/buildBakeColour', () => ({ buildBakeColour: vi.fn() }));
vi.mock('../../../../src/projection/engine/reproject/bakeTexture', () => ({ bakeTexture: vi.fn() }));
vi.mock('../../../../src/projection/engine/session/buildSessionResources', () => ({ buildSessionGpu: vi.fn(), createOrRefreshLiveMaterial: vi.fn(() => ({ dispose: vi.fn() })) }));

describe('ResidentGpuSet.bake with replacement images (upscale R10)', () => {
  it('TestR10_the_images_build_the_colour_the_bake_reads_and_it_is_freed', async () => {
    const dispose = vi.fn();
    vi.mocked(buildBakeColour).mockResolvedValue({ ok: true, value: { core: 'larger core', auxBase: 'larger base', dispose } } as never);
    vi.mocked(bakeTexture).mockResolvedValue({ ok: true, value: {} } as never);
    const gpu = { core: {}, brush: {}, aux: { target: { texture: 'resident' } }, overlap: [], dispose: vi.fn() };
    const set = new ResidentGpuSet({ renderer: {}, geometry: {}, cameras: [], atlases: [], images: {}, gpu, ledger: { clear: vi.fn() }, cutCos: { value: 0 }, policy: { blend: 'soft', fill: false, levelRule: false } } as never);
    const images = { sizes: [], open: vi.fn() } as unknown as SetImages;

    await set.bake([], 4096, {}, { images });

    expect(vi.mocked(buildBakeColour).mock.calls[0]![2]).toBe(images);
    expect(vi.mocked(bakeTexture).mock.calls[0]!.slice(2, 4)).toEqual(['larger core', 'larger base']);
    expect(dispose).toHaveBeenCalledOnce();
  });
});
