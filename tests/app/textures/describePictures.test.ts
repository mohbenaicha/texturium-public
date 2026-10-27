import { describe, expect, it } from 'vitest';
import { describePictures, isAppliedEverywhere, validSlots } from '../../../src/app/textures/describePictures';
import type { PictureRecord, SlotRecord } from '../../../src/projects/records/pictureRecords';
import type { ModelMaterialRecord, ModelTextureRecord } from '../../../src/viewport';

const materials: ModelMaterialRecord[] = [{ index: 0, name: 'Body' }, { index: 1, name: 'Cloth' }];

function original(materialIndex: number, channel: ModelTextureRecord['channel']): ModelTextureRecord {
  return { materialName: materials[materialIndex]!.name, materialIndex, channel, width: 8, height: 8, colorSpace: 'srgb', bytes: async () => new Blob(), thumbnail: async () => new Blob() };
}

function picture(id: string, createdAt: string, channel: PictureRecord['channel'] = 'albedo'): PictureRecord {
  return { id, channel, blobKey: `pictures/${id}.png`, width: 16, height: 16, createdAt, origin: { kind: 'bake', setId: 's1' } };
}

const slot = (materialIndex: number, pictureId: string, channel: SlotRecord['channel'] = 'albedo'): SlotRecord => ({ materialIndex, materialName: materials[materialIndex]?.name ?? 'Gone', channel, pictureId });

const entriesOf = (result: ReturnType<typeof describePictures>) => result.active.map((group) => [group.materialName, group.entries.map((entry) => `${entry.channel}:${entry.source === 'original' ? 'original' : entry.picture.id}`)]);

describe('describePictures (textures R2, R3, R7)', () => {
  it('textures R2 with no override each material lists its own pictures in the order albedo, normal, rough, metal; occlusion is not a slot', () => {
    const originals = [original(0, 'metal'), original(0, 'albedo'), original(0, 'occlusion'), original(1, 'normal'), original(0, 'rough')];
    const result = describePictures({ pictures: [], slots: [] }, originals, materials);
    expect(entriesOf(result)).toEqual([['Body', ['albedo:original', 'rough:original', 'metal:original']], ['Cloth', ['normal:original']]]);
    expect(result.previous).toEqual([]);
  });

  it('textures R2 an override replaces the original of its slot, and one picture applied to two materials is listed under each', () => {
    const baked = picture('p1', '2026-10-26T10:00:00.000Z');
    const result = describePictures({ pictures: [baked], slots: [slot(0, 'p1'), slot(1, 'p1')] }, [original(0, 'albedo'), original(0, 'normal')], materials);
    expect(entriesOf(result)).toEqual([['Body', ['albedo:p1', 'normal:original']], ['Cloth', ['albedo:p1']]]);
    expect(result.previous).toEqual([]);
  });

  it('textures R2 a material with nothing in force is left out, and a model with nothing at all gives no groups', () => {
    expect(describePictures({ pictures: [], slots: [] }, [original(0, 'albedo')], materials).active.map((group) => group.materialName)).toEqual(['Body']);
    expect(describePictures({ pictures: [], slots: [] }, [], materials).active).toEqual([]);
  });

  it('textures R3 a picture that no slot shows is previous, newest first', () => {
    const older = picture('a', '2026-10-25T10:00:00.000Z');
    const newer = picture('b', '2026-10-26T10:00:00.000Z');
    const shown = picture('c', '2026-10-24T10:00:00.000Z');
    const result = describePictures({ pictures: [older, newer, shown], slots: [slot(0, 'c'), slot(1, 'c')] }, [], materials);
    expect(result.previous.map((entry) => entry.id)).toEqual(['b', 'a']);
  });

  it('textures R3 pictures made at the same moment keep the later record first', () => {
    const first = picture('a', '2026-10-26T10:00:00.000Z');
    const second = picture('b', '2026-10-26T10:00:00.000Z');
    expect(describePictures({ pictures: [first, second], slots: [] }, [], materials).previous.map((entry) => entry.id)).toEqual(['b', 'a']);
  });

  it('textures R7 a picture that is on one material only still counts as in force, so it is not previous', () => {
    const baked = picture('p1', '2026-10-26T10:00:00.000Z');
    expect(describePictures({ pictures: [baked], slots: [slot(1, 'p1')] }, [], materials).previous).toEqual([]);
  });

  it('textures R17 a slot of a material the model does not have, or whose name differs, is ignored and its picture is previous', () => {
    const baked = picture('p1', '2026-10-26T10:00:00.000Z');
    const wrongIndex = slot(5, 'p1');
    const wrongName = { ...slot(0, 'p1'), materialName: 'Renamed' };
    expect(validSlots({ pictures: [baked], slots: [wrongIndex, wrongName] }, materials)).toEqual([]);
    const result = describePictures({ pictures: [baked], slots: [wrongIndex, wrongName] }, [original(0, 'albedo')], materials);
    expect(entriesOf(result)).toEqual([['Body', ['albedo:original']]]);
    expect(result.previous.map((entry) => entry.id)).toEqual(['p1']);
  });

  it('textures R17 a slot whose picture record is missing is ignored', () => {
    expect(validSlots({ pictures: [], slots: [slot(0, 'gone')] }, materials)).toEqual([]);
  });
});

describe('isAppliedEverywhere (textures R7)', () => {
  const baked = picture('p1', '2026-10-26T10:00:00.000Z');

  it('textures R7 a generated picture is applied everywhere only when every material shows it', () => {
    expect(isAppliedEverywhere({ kind: 'generated', picture: baked }, [slot(0, 'p1')], materials)).toBe(false);
    expect(isAppliedEverywhere({ kind: 'generated', picture: baked }, [slot(0, 'p1'), slot(1, 'p1')], materials)).toBe(true);
    expect(isAppliedEverywhere({ kind: 'generated', picture: baked }, [], materials)).toBe(false);
  });

  it('textures R7 an original picture is applied when its slot has no override', () => {
    expect(isAppliedEverywhere({ kind: 'original', materialIndex: 0, channel: 'albedo' }, [], materials)).toBe(true);
    expect(isAppliedEverywhere({ kind: 'original', materialIndex: 0, channel: 'albedo' }, [slot(0, 'p1')], materials)).toBe(false);
    expect(isAppliedEverywhere({ kind: 'original', materialIndex: 0, channel: 'normal' }, [slot(0, 'p1')], materials)).toBe(true);
  });
});
