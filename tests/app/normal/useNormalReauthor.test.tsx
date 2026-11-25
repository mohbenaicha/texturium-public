// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNormalReauthor } from '../../../src/app/normal/useNormalReauthor';
import type { LoadedModel } from '../../../src/projection/engine';
import type { NormalRecipeRecord } from '../../../src/projects/records/normalRecipeRecord';
import type { PictureRecord } from '../../../src/projects/records/pictureRecords';

vi.mock('../../../src/app/normal/normalBrowserCodec', () => ({
  decodeNormalPng: vi.fn(async () => ({ side: 2, rgba: new Uint8ClampedArray(16) })),
  decodeStoredBitmap: vi.fn(async () => null),
  encodeNormalPng: vi.fn(async () => new Blob([new Uint8Array([1])])),
  makeNormalBitmap: vi.fn(async () => ({ close: () => undefined }) as unknown as ImageBitmap),
}));
vi.mock('../../../src/projection/engine', () => ({ readUvMesh: vi.fn(() => ({ positions: new Float32Array(9), uvs: new Float32Array(6), indices: new Uint32Array([0, 1, 2]) })) }));

class AnsweringWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror = null;
  onmessageerror = null;
  postMessage(request: { jobId: number }): void {
    queueMicrotask(() => this.onmessage?.({ data: { kind: 'reauthor', jobId: request.jobId, pixels: { side: 2, rgba: new Uint8ClampedArray(16) } } }));
  }
  terminate(): void {}
}

const picture: PictureRecord = { id: 'n1', channel: 'normal', blobKey: 'pictures/n1.png', width: 2, height: 2, createdAt: '2026-11-24T10:00:00.000Z', origin: { kind: 'generate', channel: 'normal', sourcePictureId: null, detail: 2, modelId: 'm' } };
const recipe: NormalRecipeRecord = { pictureId: 'n1', baseBlobKey: 'normals/b1.png', baseKind: 'normal', params: { slopeDeg: 45, seamRadius: 4, seamFlatten: 100, sharpness: 0 }, createdAt: '2026-11-24T10:00:01.000Z' };
const model = {} as LoadedModel;

interface Props {
  pictures: PictureRecord[];
  model: LoadedModel | null;
  projectionOpen?: boolean;
}

function setup() {
  const saveNormalEdit = vi.fn(async () => ({ ok: true as const, value: 'saved' as const }));
  const store = { readBlob: vi.fn(async () => new Blob([new Uint8Array([7])])), saveNormalEdit };
  const onSaved = vi.fn();
  const viewport = { replacePictureBitmap: vi.fn(() => true) };
  const hook = renderHook(
    (props: Props) =>
      useNormalReauthor({
        store,
        projectId: 'p1',
        viewport,
        project: { pictures: props.pictures, slots: [], normalRecipes: [recipe], mesh: { uvSource: 'generated' } } as never,
        engineModel: props.model,
        canWrite: true,
        projectionOpen: props.projectionOpen ?? false,
        taskRunning: false,
        onSaved,
      }),
    { initialProps: { pictures: [picture], model } as Props },
  );
  return { ...hook, saveNormalEdit, onSaved };
}

async function openPanel(result: ReturnType<typeof setup>['result']): Promise<void> {
  act(() => result.current.enter('n1'));
  await waitFor(() => expect(result.current.state.phase).toBe('open'));
}

async function editOnce(result: ReturnType<typeof setup>['result']): Promise<void> {
  act(() => result.current.session.release({ slopeDeg: 60 }));
  await waitFor(() => expect(result.current.state.save).toBe('dirty'));
}

beforeEach(() => vi.stubGlobal('Worker', AnsweringWorker));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('useNormalReauthor (normal-reauthor R1-R3, R13, R14, R17)', () => {
  it('normal-reauthor R1 one row per generated normal picture; Enter is on for a loaded writable project', () => {
    const { result } = setup();
    expect(result.current.rows.map((row) => [row.pictureId, row.disabledReason])).toEqual([['n1', null]]);
  });

  it('normal-reauthor R3 opening shows the panel and writes nothing; while it is open every row refuses Enter with the panel reason', async () => {
    const { result, saveNormalEdit } = setup();
    await openPanel(result);
    expect(result.current.panelOpen).toBe(true);
    expect(result.current.openPictureId).toBe('n1');
    expect(result.current.rows[0]!.disabledReason).toBe('Close the normal panel first.');
    expect(saveNormalEdit).not.toHaveBeenCalled();
  });

  it('normal-reauthor R2 a projection set open refuses Enter with its reason', () => {
    const { result } = renderHook(() =>
      useNormalReauthor({ store: { readBlob: vi.fn(), saveNormalEdit: vi.fn() } as never, projectId: 'p1', viewport: null, project: { pictures: [picture], slots: [], normalRecipes: [recipe], mesh: { uvSource: 'generated' } } as never, engineModel: model, canWrite: true, projectionOpen: true, taskRunning: false, onSaved: vi.fn() }),
    );
    expect(result.current.rows[0]!.disabledReason).toBe('Exit the projection first.');
  });

  it('normal-reauthor R14 unloading the model closes the panel at once: nothing is saved and no message is shown', async () => {
    const { result, rerender, saveNormalEdit } = setup();
    await openPanel(result);
    await editOnce(result);
    rerender({ pictures: [picture], model: null });
    await waitFor(() => expect(result.current.panelOpen).toBe(false));
    expect(result.current.message).toBeNull();
    expect(saveNormalEdit).not.toHaveBeenCalled();
  });

  it('normal-reauthor R17 deleting the open picture closes the panel at once without saving, saying the map was deleted', async () => {
    const { result, rerender, saveNormalEdit } = setup();
    await openPanel(result);
    await editOnce(result);
    rerender({ pictures: [], model });
    await waitFor(() => expect(result.current.panelOpen).toBe(false));
    expect(result.current.message).toBe('The normal map was deleted.');
    expect(saveNormalEdit).not.toHaveBeenCalled();
  });

  it('normal-reauthor R14 closing the project (the view going away) saves an edit that is still waiting for its timer', async () => {
    const { result, unmount, saveNormalEdit } = setup();
    await openPanel(result);
    await editOnce(result);
    unmount();
    await waitFor(() => expect(saveNormalEdit).toHaveBeenCalledTimes(1));
  });

  it('normal-reauthor R13 a flush (export, Download model, leaving) saves the edit and leaves the panel open; the project record is read again', async () => {
    const { result, saveNormalEdit, onSaved } = setup();
    await openPanel(result);
    await editOnce(result);
    await act(async () => void (await result.current.session.flush()));
    expect(saveNormalEdit).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(result.current.panelOpen).toBe(true);
  });

  it('normal-reauthor R14 Close saves and clears the panel flag and the open picture', async () => {
    const { result, saveNormalEdit } = setup();
    await openPanel(result);
    await editOnce(result);
    await act(async () => void (await result.current.session.close()));
    expect(saveNormalEdit).toHaveBeenCalledTimes(1);
    expect(result.current.panelOpen).toBe(false);
    expect(result.current.openPictureId).toBeNull();
  });
});
