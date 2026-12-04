// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useBakeUpscale } from '../../../src/app/host/useBakeUpscale';
import { createGenerateStore } from '../../../src/generation/generateStore';

afterEach(cleanup);

function mount(kind: 'albedo' | 'mask' = 'albedo', ensured = true) {
  const panel = createGenerateStore();
  const prompt = { ensurePackage: vi.fn(async () => ensured), upscale: vi.fn(async () => ({})), dialog: null };
  const store = { readBlob: vi.fn(async () => new Blob(['x'])) };
  const open = { set: { images: [{ width: 4, height: 8, blobKey: 'a' }] }, session: { getSnapshot: () => ({ kind }) } };
  const { result } = renderHook(() => useBakeUpscale({ store: store as never, projectId: 'p', open: open as never, panel, usePrompt: () => prompt }));
  return { panel, prompt, store, result };
}

describe('useBakeUpscale (upscale R4, R5, R12)', () => {
  it('TestR12_with_None_nothing_is_asked_or_loaded', async () => {
    const { result, prompt } = mount();
    await expect(result.current.prepareBake()).resolves.toEqual({});
    expect(prompt.upscale).not.toHaveBeenCalled();
    expect(prompt.ensurePackage).not.toHaveBeenCalled();
  });

  it('TestR12_a_mask_set_is_never_upscaled', async () => {
    const { result, prompt, panel } = mount('mask');
    panel.getState().setUpscale('2x');
    await expect(result.current.prepareBake()).resolves.toEqual({});
    expect(prompt.upscale).not.toHaveBeenCalled();
  });

  it('TestR5_with_2x_an_albedo_set_hands_its_stored_images_to_the_upscaler', async () => {
    const bitmap = {};
    vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap));
    const { result, prompt, panel, store } = mount();
    panel.getState().setUpscale('2x');
    await result.current.prepareBake();
    const images = (prompt.upscale.mock.calls[0] as unknown as [{ sizes: unknown; open(index: number): Promise<unknown> }])[0];
    expect(images.sizes).toEqual([{ width: 4, height: 8 }]);
    await expect(images.open(0)).resolves.toEqual({ ok: true, value: bitmap });
    expect(store.readBlob).toHaveBeenCalledWith('p', 'a');
    vi.unstubAllGlobals();
  });

  it('TestR4_choosing_2x_asks_for_the_package_and_a_refusal_goes_back_to_None', async () => {
    const kept = mount();
    await act(async () => kept.result.current.chooseUpscale('2x'));
    expect(kept.prompt.ensurePackage).toHaveBeenCalledOnce();
    expect(kept.panel.getState().upscale).toBe('2x');
    const refused = mount('albedo', false);
    await act(async () => refused.result.current.chooseUpscale('2x'));
    expect(refused.panel.getState().upscale).toBe('none');
  });

  it('TestR4_choosing_None_asks_nothing', async () => {
    const { result, prompt } = mount();
    await act(async () => result.current.chooseUpscale('none'));
    expect(prompt.ensurePackage).not.toHaveBeenCalled();
  });
});
