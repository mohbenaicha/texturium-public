// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAppliedPictures } from '../../../src/app/textures/useAppliedPictures';
import type { PictureRecord, SlotRecord } from '../../../src/projects/records/pictureRecords';
import type { ModelMaterialRecord } from '../../../src/viewport';

afterEach(cleanup);

const materials: ModelMaterialRecord[] = [{ index: 0, name: 'Body' }, { index: 1, name: 'Cloth' }];
const picture = (id: string): PictureRecord => ({ id, channel: 'albedo', blobKey: `pictures/${id}.png`, width: 8, height: 8, createdAt: '2026-10-26T10:00:00.000Z', origin: { kind: 'bake', setId: 's' } });
const slot = (materialIndex: number, pictureId: string): SlotRecord => ({ materialIndex, materialName: materials[materialIndex]?.name ?? 'Gone', channel: 'albedo', pictureId });

function setup(initial: { pictures: PictureRecord[]; slots: SlotRecord[] }, options: { readBlob?: (projectId: string, key: string) => Promise<Blob | null>; decodeImage?: (blob: Blob) => Promise<ImageBitmap> } = {}) {
  const setMaterialPicture = vi.fn();
  const viewport = { setMaterialPicture } as never;
  const bitmaps: ImageBitmap[] = [];
  const decodeImage = options.decodeImage ?? vi.fn(async () => {
    const bitmap = { close: vi.fn() } as unknown as ImageBitmap;
    bitmaps.push(bitmap);
    return bitmap;
  });
  const readBlob = vi.fn(options.readBlob ?? (async () => new Blob(['png'])));
  const hook = renderHook((props: { project: { pictures: PictureRecord[]; slots: SlotRecord[] }; modelKey: number }) => useAppliedPictures({ store: { readBlob }, projectId: 'p1', project: props.project, materials, modelKey: props.modelKey, viewport, decodeImage }), { initialProps: { project: initial, modelKey: 1 } });
  return { ...hook, setMaterialPicture, readBlob, decodeImage, bitmaps };
}

describe('useAppliedPictures (textures R12, R13, R20)', () => {
  it('textures R20 only the pictures in force are read, once per picture, however many slots show it', async () => {
    const { setMaterialPicture, readBlob, decodeImage } = setup({ pictures: [picture('p1'), picture('p2')], slots: [slot(0, 'p1'), slot(1, 'p1')] });
    await waitFor(() => expect(setMaterialPicture).toHaveBeenCalledTimes(2));
    expect(readBlob.mock.calls.map(([, key]) => key)).toEqual(['pictures/p1.png']);
    expect(decodeImage).toHaveBeenCalledTimes(1);
    const [first, second] = setMaterialPicture.mock.calls as [number, string, { id: string; bitmap: ImageBitmap }][];
    expect([first![0], first![1], first![2].id]).toEqual([0, 'albedo', 'p1']);
    expect(second![2].bitmap).toBe(first![2].bitmap);
  });

  it('textures R13 a slot added later is applied and one that is gone is cleared, without touching the others', async () => {
    const { setMaterialPicture, rerender } = setup({ pictures: [picture('p1')], slots: [slot(0, 'p1')] });
    await waitFor(() => expect(setMaterialPicture).toHaveBeenCalledTimes(1));
    rerender({ project: { pictures: [picture('p1'), picture('p2')], slots: [slot(0, 'p1'), slot(1, 'p2')] }, modelKey: 1 });
    await waitFor(() => expect(setMaterialPicture).toHaveBeenCalledTimes(2));
    expect(setMaterialPicture.mock.calls[1]!.slice(0, 2)).toEqual([1, 'albedo']);
    rerender({ project: { pictures: [picture('p1'), picture('p2')], slots: [slot(1, 'p2')] }, modelKey: 1 });
    await waitFor(() => expect(setMaterialPicture).toHaveBeenCalledTimes(3));
    expect(setMaterialPicture.mock.calls[2]).toEqual([0, 'albedo', null]);
  });

  it('textures R13 a record that changes nothing in the slots makes no call and reads no file', async () => {
    const project = { pictures: [picture('p1')], slots: [slot(0, 'p1')] };
    const { setMaterialPicture, readBlob, rerender } = setup(project);
    await waitFor(() => expect(setMaterialPicture).toHaveBeenCalledTimes(1));
    rerender({ project: { pictures: [...project.pictures], slots: [...project.slots] }, modelKey: 1 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(setMaterialPicture).toHaveBeenCalledTimes(1);
    expect(readBlob).toHaveBeenCalledTimes(1);
  });

  it('textures R13 a slot moved from one picture to another applies the new one', async () => {
    const { setMaterialPicture, rerender } = setup({ pictures: [picture('p1'), picture('p2')], slots: [slot(0, 'p1')] });
    await waitFor(() => expect(setMaterialPicture).toHaveBeenCalledTimes(1));
    rerender({ project: { pictures: [picture('p1'), picture('p2')], slots: [slot(0, 'p2')] }, modelKey: 1 });
    await waitFor(() => expect(setMaterialPicture).toHaveBeenCalledTimes(2));
    expect(setMaterialPicture.mock.calls[1]![2]).toMatchObject({ id: 'p2' });
  });

  it('textures R13 a new model (a new key) gets every picture again, since it has none of the old model\'s', async () => {
    const project = { pictures: [picture('p1')], slots: [slot(0, 'p1')] };
    const { setMaterialPicture, rerender } = setup(project);
    await waitFor(() => expect(setMaterialPicture).toHaveBeenCalledTimes(1));
    rerender({ project, modelKey: 2 });
    await waitFor(() => expect(setMaterialPicture).toHaveBeenCalledTimes(2));
  });

  it('textures R12 rapid changes end on the latest: a decode that finishes late is closed and dropped', async () => {
    const releases: Record<string, () => void> = {};
    const decoded: Record<string, ImageBitmap> = {};
    const readBlob = async (_projectId: string, key: string): Promise<Blob | null> => new Blob([key]);
    const decodeImage = vi.fn((blob: Blob) => new Promise<ImageBitmap>((resolve) => {
      void blob.text().then((key) => {
        const bitmap = { close: vi.fn(), key } as unknown as ImageBitmap;
        decoded[key] = bitmap;
        releases[key] = () => resolve(bitmap);
      });
    }));
    const { setMaterialPicture, rerender } = setup({ pictures: [picture('a'), picture('b')], slots: [slot(0, 'a')] }, { readBlob, decodeImage });
    await waitFor(() => expect(releases['pictures/a.png']).toBeDefined());
    rerender({ project: { pictures: [picture('a'), picture('b')], slots: [slot(0, 'b')] }, modelKey: 1 });
    await waitFor(() => expect(releases['pictures/b.png']).toBeDefined());
    releases['pictures/b.png']!();
    await waitFor(() => expect(setMaterialPicture).toHaveBeenCalledTimes(1));
    releases['pictures/a.png']!();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(setMaterialPicture).toHaveBeenCalledTimes(1);
    expect(setMaterialPicture.mock.calls[0]![2]).toMatchObject({ id: 'b' });
    expect(decoded['pictures/a.png']!.close).toHaveBeenCalledTimes(1);
  });

  it('textures R13 a picture that cannot be read or decoded is reported, its slot keeps the original, and the others still apply', async () => {
    const readBlob = async (_projectId: string, key: string): Promise<Blob | null> => (key.includes('bad') ? null : new Blob(['x']));
    const { result, setMaterialPicture } = setup({ pictures: [picture('bad'), picture('good')], slots: [slot(0, 'bad'), slot(1, 'good')] }, { readBlob });
    await waitFor(() => expect(setMaterialPicture).toHaveBeenCalledTimes(1));
    expect(setMaterialPicture.mock.calls[0]![0]).toBe(1);
    await waitFor(() => expect([...result.current.unreadable]).toEqual(['bad']));
  });

  it('textures R13 an unreadable picture stays reported while another picture is applied, and the report goes when its slot goes', async () => {
    const readBlob = async (_projectId: string, key: string): Promise<Blob | null> => (key.includes('bad') ? null : new Blob(['x']));
    const { result, setMaterialPicture, rerender } = setup({ pictures: [picture('bad')], slots: [slot(0, 'bad')] }, { readBlob });
    await waitFor(() => expect([...result.current.unreadable]).toEqual(['bad']));
    rerender({ project: { pictures: [picture('bad'), picture('good')], slots: [slot(0, 'bad'), slot(1, 'good')] }, modelKey: 1 });
    await waitFor(() => expect(setMaterialPicture).toHaveBeenCalledTimes(1));
    expect([...result.current.unreadable]).toEqual(['bad']);
    rerender({ project: { pictures: [picture('bad'), picture('good')], slots: [slot(1, 'good')] }, modelKey: 1 });
    await waitFor(() => expect([...result.current.unreadable]).toEqual([]));
  });

  it('textures R13 a picture that cannot be decoded counts the same as one that cannot be read', async () => {
    const decodeImage = vi.fn(async () => {
      throw new Error('not a picture');
    });
    const { result, setMaterialPicture } = setup({ pictures: [picture('p1')], slots: [slot(0, 'p1')] }, { decodeImage });
    await waitFor(() => expect([...result.current.unreadable]).toEqual(['p1']));
    expect(setMaterialPicture).not.toHaveBeenCalled();
  });

  it('textures R17 a slot of a material the model does not have is not applied', async () => {
    const { setMaterialPicture, readBlob } = setup({ pictures: [picture('p1')], slots: [slot(7, 'p1')] });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(setMaterialPicture).not.toHaveBeenCalled();
    expect(readBlob).not.toHaveBeenCalled();
  });
});
