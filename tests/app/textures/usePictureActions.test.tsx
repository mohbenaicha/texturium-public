// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { usePictureActions } from '../../../src/app/textures/usePictureActions';
import type { PictureRecord, SlotRecord } from '../../../src/projects/records/pictureRecords';
import type { StoreResult } from '../../../src/projects/storeError';

afterEach(cleanup);

const materials = [{ index: 0, name: 'Body' }, { index: 1, name: 'Cloth' }];
const picture = (id: string): PictureRecord => ({ id, channel: 'albedo', blobKey: `pictures/${id}.png`, width: 8, height: 8, createdAt: '2026-10-26T10:00:00.000Z', origin: { kind: 'bake', setId: 's' } });
const ok: StoreResult<void> = { ok: true, value: undefined };

const slotOf = (materialIndex: number, materialName: string, channel: SlotRecord['channel'], pictureId: string): SlotRecord => ({ materialIndex, materialName, channel, pictureId });

function setup(options: { lockReason?: string | null; slots?: SlotRecord[]; store?: Partial<Record<'applyPicture' | 'clearSlots' | 'deletePictures', unknown>> } = {}) {
  const store = {
    applyPicture: vi.fn(async () => ok),
    clearSlots: vi.fn(async () => ok),
    deletePictures: vi.fn(async (_projectId: string, ids: string[]) => ({ ok: true as const, value: { deleted: ids.length } })),
    ...options.store,
  };
  const refresh = vi.fn(async () => undefined);
  const hook = renderHook(() => usePictureActions({ store: store as never, projectId: 'p1', materials, pictures: [picture('a'), picture('b')], slots: options.slots ?? [], lockReason: options.lockReason ?? null, refresh }));
  return { ...hook, store, refresh };
}

describe('usePictureActions (textures R7, R9, R10, R11, R18)', () => {
  it('textures R7 apply sets the slot of the picture for every material of the model, then refreshes the record', async () => {
    const { result, store, refresh } = setup();
    await act(() => result.current.apply('a'));
    expect(store.applyPicture).toHaveBeenCalledWith('p1', 'a', [{ materialIndex: 0, materialName: 'Body' }, { materialIndex: 1, materialName: 'Cloth' }]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(result.current.message).toBeNull();
  });

  it('textures R7 applying an original sets only that slot back, by clearing its override', async () => {
    const { result, store } = setup();
    await act(() => result.current.applyOriginal(1, 'normal'));
    expect(store.clearSlots).toHaveBeenCalledWith('p1', { slots: [{ materialIndex: 1, channel: 'normal' }] });
  });

  it('textures R17 apply drops the slots the model does not have (renamed or missing material, missing picture) before it writes, and leaves the valid ones', async () => {
    const stale = [slotOf(0, 'Old body', 'normal', 'a'), slotOf(5, 'Gone', 'albedo', 'a'), slotOf(1, 'Cloth', 'rough', 'missing')];
    const { result, store } = setup({ slots: [...stale, slotOf(1, 'Cloth', 'albedo', 'b')] });
    await act(() => result.current.apply('a'));
    expect(store.clearSlots).toHaveBeenCalledWith('p1', { slots: [{ materialIndex: 0, channel: 'normal' }, { materialIndex: 5, channel: 'albedo' }, { materialIndex: 1, channel: 'rough' }] });
    const orderOf = (call: unknown): number => (call as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0] as number;
    expect(orderOf(store.clearSlots)).toBeLessThan(orderOf(store.applyPicture));
  });

  it('textures R17 applying an original also drops the invalid slots; with only valid slots no extra call is made', async () => {
    const stale = setup({ slots: [slotOf(0, 'Old body', 'normal', 'a')] });
    await act(() => stale.result.current.applyOriginal(1, 'normal'));
    expect(stale.store.clearSlots).toHaveBeenCalledTimes(2);
    const clean = setup({ slots: [slotOf(0, 'Body', 'normal', 'a')] });
    await act(() => clean.result.current.apply('b'));
    expect(clean.store.clearSlots).not.toHaveBeenCalled();
  });

  it('textures R17 when dropping the invalid slots fails, the apply is not made and the message says why', async () => {
    const { result, store } = setup({ slots: [slotOf(0, 'Old body', 'normal', 'a')], store: { clearSlots: vi.fn(async () => ({ ok: false as const, error: { code: 'storage-unavailable', message: 'The disk refused.' } })) } });
    await act(() => result.current.apply('a'));
    expect(store.applyPicture).not.toHaveBeenCalled();
    expect(result.current.message).toBe('The disk refused.');
  });

  it('textures R9 taking a picture off the model clears every slot that shows it and erases nothing', async () => {
    const { result, store } = setup();
    await act(() => result.current.takeOff('a'));
    expect(store.clearSlots).toHaveBeenCalledWith('p1', { pictureIds: ['a'] });
    expect(store.deletePictures).not.toHaveBeenCalled();
  });

  it('textures R10 take off all clears every override', async () => {
    const { result, store } = setup();
    await act(() => result.current.takeOffAll());
    expect(store.clearSlots).toHaveBeenCalledWith('p1', 'all');
  });

  it('textures R9 delete removes the picture for good and refreshes the record', async () => {
    const { result, store, refresh } = setup();
    await act(() => result.current.deleteOne('a'));
    expect(store.deletePictures).toHaveBeenCalledWith('p1', ['a']);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('textures R11 delete all with some failures says how many went and why, and still refreshes so the rest stay listed', async () => {
    const deletePictures = vi.fn(async () => ({ ok: false as const, error: { code: 'aborted' as const, message: 'The storage is busy.' }, deleted: 1 }));
    const { result, refresh } = setup({ store: { deletePictures } });
    await act(() => result.current.deleteMany(['a', 'b']));
    expect(result.current.message).toBe('Deleted 1 of 2. The storage is busy.');
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('textures R12 a failed apply shows the store\'s message and the next action starts clean', async () => {
    const applyPicture = vi.fn(async () => ({ ok: false as const, error: { code: 'quota-exceeded' as const, message: 'The browser is out of space.' } }));
    const { result } = setup({ store: { applyPicture } });
    await act(() => result.current.apply('a'));
    expect(result.current.message).toBe('The browser is out of space.');
    await act(() => result.current.takeOffAll());
    expect(result.current.message).toBeNull();
  });

  it('textures R18 while locked no change is made and the reason is given', async () => {
    const { result, store, refresh } = setup({ lockReason: 'This project is open in another tab.' });
    expect(result.current.disabledReason).toBe('This project is open in another tab.');
    await act(async () => {
      await result.current.apply('a');
      await result.current.applyOriginal(0, 'albedo');
      await result.current.takeOff('a');
      await result.current.takeOffAll();
      await result.current.deleteOne('a');
      await result.current.deleteMany(['a']);
    });
    expect(store.applyPicture).not.toHaveBeenCalled();
    expect(store.clearSlots).not.toHaveBeenCalled();
    expect(store.deletePictures).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('textures R18 one change at a time: a second action while one runs is refused', async () => {
    let release: (value: StoreResult<void>) => void = () => undefined;
    const applyPicture = vi.fn(() => new Promise<StoreResult<void>>((resolve) => (release = resolve)));
    const { result, store } = setup({ store: { applyPicture } });
    let first!: Promise<void>;
    act(() => {
      first = result.current.apply('a');
    });
    expect(result.current.busy).toBe(true);
    await act(() => result.current.takeOffAll());
    expect(store.clearSlots).not.toHaveBeenCalled();
    await act(async () => {
      release(ok);
      await first;
    });
    expect(result.current.busy).toBe(false);
  });

  it('textures R7 with no model shown there is nothing to apply to, so apply changes nothing', async () => {
    const store = { applyPicture: vi.fn(), clearSlots: vi.fn(), deletePictures: vi.fn() };
    const { result } = renderHook(() => usePictureActions({ store: store as never, projectId: 'p1', materials: null, pictures: [], slots: [], lockReason: null, refresh: async () => undefined }));
    await act(() => result.current.apply('a'));
    expect(store.applyPicture).not.toHaveBeenCalled();
  });
});
