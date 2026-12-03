import { beforeEach, describe, expect, it, vi } from 'vitest';
import { accumulateAuxBase } from '../../../../src/projection/engine/reproject/accumulateAuxBase';
import { bakeTexture } from '../../../../src/projection/engine/reproject/bakeTexture';
import { ResidentGpuSet } from '../../../../src/projection/engine/session/residentGpuSet';

vi.mock('../../../../src/projection/engine/reproject/accumulateAuxBase', () => ({ accumulateAuxBase: vi.fn() }));
vi.mock('../../../../src/projection/engine/reproject/bakeTexture', () => ({ bakeTexture: vi.fn() }));
vi.mock('../../../../src/projection/engine/session/buildSessionResources', () => ({ buildSessionGpu: vi.fn(), createOrRefreshLiveMaterial: vi.fn(() => ({ dispose: vi.fn() })) }));

const dispose = vi.fn();

function createSet(cameraCount: number): ResidentGpuSet {
  const gpu = { core: {}, brush: {}, aux: { target: { texture: 'resident' } }, overlap: [], dispose: vi.fn() };
  const cameras = Array.from({ length: cameraCount }, (_, index) => ({ id: `c${index}` }));
  return new ResidentGpuSet({ renderer: {}, geometry: {}, cameras, atlases: [], images: {}, gpu, ledger: { clear: vi.fn() }, cutCos: { value: 0 }, policy: { blend: 'soft', fill: false, levelRule: false } } as never);
}

const auxOfBake = (): unknown => vi.mocked(bakeTexture).mock.calls[0]![3];
const auxSizeAsked = (): unknown => vi.mocked(accumulateAuxBase).mock.calls[0]![7];

describe('ResidentGpuSet.bake close-up base (engine R30)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(bakeTexture).mockResolvedValue({ ok: true, value: {} } as never);
    vi.mocked(accumulateAuxBase).mockResolvedValue({ ok: true, value: { target: { texture: 'large' }, dispose } } as never);
  });

  it('TestR30_a_bake_up_to_2048_uses_the_resident_base', async () => {
    await createSet(8).bake([], 2048, {});
    expect(accumulateAuxBase).not.toHaveBeenCalled();
    expect(auxOfBake()).toBe('resident');
  });

  it('TestR30_a_larger_bake_builds_a_base_at_its_size_and_frees_it', async () => {
    await createSet(8).bake([], 4096, {});
    expect(auxSizeAsked()).toMatchObject({ sizePx: 4096 });
    expect(auxOfBake()).toBe('large');
    expect(dispose).toHaveBeenCalledOnce();
  });

  it('TestR30_the_larger_base_stops_at_4096', async () => {
    await createSet(8).bake([], 8192, {});
    expect(auxSizeAsked()).toMatchObject({ sizePx: 4096 });
  });

  it('TestR30_a_set_without_close_ups_builds_no_base', async () => {
    await createSet(6).bake([], 4096, {});
    expect(accumulateAuxBase).not.toHaveBeenCalled();
  });

  it('TestR30_a_base_that_cannot_be_built_fails_the_bake', async () => {
    const failure = { ok: false, error: { code: 'internal', message: 'no' } } as const;
    vi.mocked(accumulateAuxBase).mockResolvedValue(failure);
    await expect(createSet(8).bake([], 4096, {})).resolves.toBe(failure);
    expect(bakeTexture).not.toHaveBeenCalled();
  });
});
