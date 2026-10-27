import { describe, expect, it, vi } from 'vitest';
import { downloadModel } from '../../src/app/downloadModel';
import type { PictureRecord, SlotRecord } from '../../src/projects/records/pictureRecords';

const materials = [{ index: 0, name: 'Body' }, { index: 1, name: 'Cloth' }];
const picture = (id: string, channel: PictureRecord['channel'] = 'albedo'): PictureRecord => ({ id, channel, blobKey: `pictures/${id}.png`, width: 4, height: 4, createdAt: '2026-10-26T10:00:00.000Z', origin: { kind: 'bake', setId: 's' } });
const slot = (materialIndex: number, pictureId: string, channel: SlotRecord['channel'] = 'albedo'): SlotRecord => ({ materialIndex, materialName: materials[materialIndex]?.name ?? 'Gone', channel, pictureId });

function setup(options: { pictures?: PictureRecord[]; slots?: SlotRecord[]; readBlob?: (projectId: string, key: string) => Promise<Blob | null>; exported?: Awaited<ReturnType<typeof import('../../src/viewport').exportModelWithPictures>>; projectName?: string } = {}) {
  const readBlob = vi.fn(options.readBlob ?? (async (_projectId: string, key: string) => new Blob([key])));
  const exportModel = vi.fn(async () => options.exported ?? { ok: true as const, value: new Blob(['glb-out']) });
  const save = vi.fn();
  const run = () =>
    downloadModel({
      store: { readBlob },
      project: { id: 'p1', name: options.projectName ?? 'Table', modelBlobKey: 'model.glb', pictures: options.pictures ?? [], slots: options.slots ?? [] },
      materials,
      exportModel,
      save,
    });
  return { run, readBlob, exportModel, save };
}

describe('downloadModel (textures R15)', () => {
  it('textures R15 saves the exported model as <project name>.glb', async () => {
    const h = setup();
    expect(await h.run()).toEqual({ ok: true });
    expect(h.save).toHaveBeenCalledTimes(1);
    const [blob, name] = h.save.mock.calls[0] as [Blob, string];
    expect(name).toBe('Table.glb');
    expect(await blob.text()).toBe('glb-out');
  });

  it('textures R15 the model file is read and handed to the exporter with the pictures in force: each slot with its channel and picture', async () => {
    const h = setup({ pictures: [picture('a'), picture('n', 'normal')], slots: [slot(0, 'a'), slot(1, 'a'), { ...slot(0, 'n'), channel: 'normal' }] });
    await h.run();
    const [glb, layers] = h.exportModel.mock.calls[0] as unknown as [ArrayBuffer, { materialIndex: number; channel: string; blob: Blob }[]];
    expect(glb.byteLength).toBeGreaterThan(0);
    expect(layers.map((layer) => [layer.materialIndex, layer.channel])).toEqual([[0, 'albedo'], [1, 'albedo'], [0, 'normal']]);
  });

  it('textures R15 a picture used by several materials is read once and handed over as one blob, so it becomes one image', async () => {
    const h = setup({ pictures: [picture('a')], slots: [slot(0, 'a'), slot(1, 'a')] });
    await h.run();
    const keys = h.readBlob.mock.calls.map(([, key]) => key);
    expect(keys.filter((key) => key === 'pictures/a.png')).toHaveLength(1);
    const layers = (h.exportModel.mock.calls[0] as unknown as [unknown, { blob: Blob }[]])[1];
    expect(layers[0]!.blob).toBe(layers[1]!.blob);
  });

  it('textures R15 pictures that are in force nowhere are not read or written (Previously generated stays out)', async () => {
    const h = setup({ pictures: [picture('a'), picture('old')], slots: [slot(0, 'a')] });
    await h.run();
    expect(h.readBlob.mock.calls.map(([, key]) => key)).not.toContain('pictures/old.png');
    expect((h.exportModel.mock.calls[0] as unknown as [unknown, unknown[]])[1]).toHaveLength(1);
  });

  it('textures R15 a model with no override is exported as the file has it, with no pictures', async () => {
    const h = setup();
    await h.run();
    expect((h.exportModel.mock.calls[0] as unknown as [unknown, unknown[]])[1]).toEqual([]);
  });

  it('textures R17 a slot of a material the model does not have, or of a picture that does not exist, is not written', async () => {
    const h = setup({ pictures: [picture('a')], slots: [slot(7, 'a'), slot(0, 'ghost')] });
    await h.run();
    expect((h.exportModel.mock.calls[0] as unknown as [unknown, unknown[]])[1]).toEqual([]);
  });

  it('textures R15 a name that cannot be a file name is cleaned, and a blank one falls back to "model"', async () => {
    const odd = setup({ projectName: 'Chair: v2/final?' });
    await odd.run();
    expect((odd.save.mock.calls[0] as [Blob, string])[1]).toBe('Chair_ v2_final_.glb');
    const blank = setup({ projectName: '  ' });
    await blank.run();
    expect((blank.save.mock.calls[0] as [Blob, string])[1]).toBe('model.glb');
  });

  it('textures R15 the exporter\'s message is the failure message, and nothing is saved', async () => {
    const h = setup({ exported: { ok: false, error: { code: 'export-failed', message: 'The model uses KTX2 textures, which cannot be written.' } } });
    expect(await h.run()).toEqual({ ok: false, message: 'The model uses KTX2 textures, which cannot be written.' });
    expect(h.save).not.toHaveBeenCalled();
  });

  it('textures R15 a model file that is missing is a failure with a message', async () => {
    const h = setup({ readBlob: async () => null });
    expect(await h.run()).toEqual({ ok: false, message: 'The model file for this project is missing.' });
    expect(h.exportModel).not.toHaveBeenCalled();
  });

  it('textures R13 a picture in force whose file is missing stops the download and names the problem', async () => {
    const h = setup({ pictures: [picture('a')], slots: [slot(0, 'a')], readBlob: async (_id, key) => (key === 'pictures/a.png' ? null : new Blob(['x'])) });
    expect(await h.run()).toEqual({ ok: false, message: 'A picture of the model could not be read, so the model was not downloaded.' });
    expect(h.save).not.toHaveBeenCalled();
  });

  it('textures R15 an exporter that throws is a failure, not a crash', async () => {
    const h = setup();
    h.exportModel.mockRejectedValueOnce(new Error('boom'));
    expect(await h.run()).toEqual({ ok: false, message: 'The model could not be downloaded.' });
  });
});
