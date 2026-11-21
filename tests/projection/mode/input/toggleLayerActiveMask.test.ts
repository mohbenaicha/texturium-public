import { describe, expect, it, vi } from 'vitest';
import { toggleLayerActive } from '../../../../src/projection/mode/input/toggleLayerActive';
import { createModeStore } from '../../../../src/projection/mode/modeStore';

const closest = (layer: number): boolean[] => [0, 1, 2, 3, 4, 5].map((i) => i === layer);

describe('toggleLayerActive in a mask set (mask-mode R2)', () => {
  it('mask-mode R2 pressing another layer asks the session to switch it on and the store keeps only that layer', () => {
    const store = createModeStore();
    store.getState().enterSet(closest(1), 'mask');
    const session = { setLayerActive: vi.fn(() => ({ ok: true as const, value: undefined })) };
    toggleLayerActive(store, session, 3);
    expect(session.setLayerActive).toHaveBeenCalledWith(3, true);
    expect(store.getState().activeLayers).toEqual(closest(3));
  });

  it('mask-mode R2 pressing the only active layer asks to keep it on, never to switch it off', () => {
    const store = createModeStore();
    store.getState().enterSet(closest(1), 'mask');
    const session = { setLayerActive: vi.fn(() => ({ ok: true as const, value: undefined })) };
    toggleLayerActive(store, session, 1);
    expect(session.setLayerActive).toHaveBeenCalledWith(1, true);
    expect(store.getState().activeLayers).toEqual(closest(1));
  });

  it('mask-mode R2 a refused change leaves the store as it was', () => {
    const store = createModeStore();
    store.getState().enterSet(closest(1), 'mask');
    const session = { setLayerActive: () => ({ ok: false as const, error: { code: 'internal' as const, message: 'busy' } }) };
    toggleLayerActive(store, session, 3);
    expect(store.getState().activeLayers).toEqual(closest(1));
  });
});
