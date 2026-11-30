// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SetupPreview } from '../../../src/app/generate/setupPreview';
import { useSetupPictures, type TakePictures } from '../../../src/app/generate/useSetupPictures';
import type { UserCameraRecord } from '../../../src/generation';

afterEach(cleanup);

const camera = (azimuthDeg: number): UserCameraRecord => ({ azimuthDeg, elevationDeg: 0, halfInRadii: 1, rightInRadii: 0, upInRadii: 0 });
const preview = (name: string) => ({ snapshots: [new Blob([name])], measured: {} }) as unknown as SetupPreview;

function setup(take: TakePictures = vi.fn(async (cameras) => ({ ok: true as const, value: preview(cameras === null ? 'simple' : `custom-${cameras.length}`) }))) {
  const onSimpleFailure = vi.fn();
  const view = renderHook(({ shown, inputs }: { shown: UserCameraRecord[] | null; inputs: readonly unknown[] }) => useSetupPictures({ shown, inputs, take, onSimpleFailure }), {
    initialProps: { shown: null as UserCameraRecord[] | null, inputs: ['grey'] as readonly unknown[] },
  });
  const show = (shown: UserCameraRecord[] | null, inputs: readonly unknown[] = ['grey']) => view.rerender({ shown, inputs });
  return { ...view, take, onSimpleFailure, show };
}

describe('useSetupPictures (custom-cameras R19)', () => {
  it('R19 renders the pictures of the shown cameras and answers for exactly that list', async () => {
    const h = setup();
    await waitFor(() => expect(h.result.current.simple).not.toBeNull());
    h.show([camera(0)]);
    expect(h.result.current.customOf([camera(0)])).toEqual({ preview: null, problem: null });
    await waitFor(() => expect(h.result.current.customOf([camera(0)]).preview).not.toBeNull());
    expect(h.result.current.customOf([camera(90)])).toEqual({ preview: null, problem: null });
  });

  it('R19 switching tabs renders nothing a second time', async () => {
    const h = setup();
    await waitFor(() => expect(h.result.current.simple).not.toBeNull());
    h.show([camera(0)]);
    await waitFor(() => expect(h.result.current.customOf([camera(0)]).preview).not.toBeNull());
    await act(async () => h.show(null));
    await act(async () => h.show([camera(0)]));
    expect(h.take).toHaveBeenCalledTimes(2);
  });

  it('R19 changed cameras are rendered again, and other cameras pictures are never given for them', async () => {
    const h = setup();
    h.show([camera(0)]);
    await waitFor(() => expect(h.result.current.customOf([camera(0)]).preview).not.toBeNull());
    h.show([camera(0), camera(90)]);
    expect(h.result.current.customOf([camera(0), camera(90)]).preview).toBeNull();
    await waitFor(() => expect(h.result.current.customOf([camera(0), camera(90)]).preview).not.toBeNull());
  });

  it('R19 with no camera nothing is rendered', async () => {
    const take = vi.fn(async () => ({ ok: true as const, value: preview('x') }));
    const h = setup(take);
    await waitFor(() => expect(take).toHaveBeenCalledTimes(1));
    await act(async () => h.show([]));
    expect(take).toHaveBeenCalledTimes(1);
  });

  it('R19 a failure on Custom is kept as the reason for that list, and does not end the setup', async () => {
    const h = setup(vi.fn(async (cameras) => (cameras === null ? { ok: true as const, value: preview('simple') } : { ok: false as const, message: 'Camera 1 sees none of the model.' })));
    h.show([camera(0)]);
    await waitFor(() => expect(h.result.current.customOf([camera(0)]).problem).toBe('Camera 1 sees none of the model.'));
    expect(h.onSimpleFailure).not.toHaveBeenCalled();
  });

  it('R19 a failure on Simple is reported as today', async () => {
    const h = setup(vi.fn(async () => ({ ok: false as const, message: 'lost' })));
    await waitFor(() => expect(h.onSimpleFailure).toHaveBeenCalledWith('lost'));
  });

  it('R19 changed inputs drop what was rendered and render it again', async () => {
    const h = setup();
    await waitFor(() => expect(h.result.current.simple).not.toBeNull());
    h.show(null, ['wireframe']);
    expect(h.result.current.simple).toBeNull();
    await waitFor(() => expect(h.result.current.simple).not.toBeNull());
    expect(h.take).toHaveBeenCalledTimes(2);
  });

  it('R19 a result that arrives after the cameras changed is dropped', async () => {
    const holds: (() => void)[] = [];
    const take = vi.fn<TakePictures>((cameras) => new Promise((resolve) => holds.push(() => resolve({ ok: true, value: preview(`${cameras?.length ?? 0}`) }))));
    const h = setup(take);
    h.show([camera(0)]);
    h.show([camera(0), camera(90)]);
    await act(async () => holds[1]!());
    expect(h.result.current.customOf([camera(0)]).preview).toBeNull();
    expect((take.mock.calls[1]![1] as AbortSignal).aborted).toBe(true);
  });
});
