import { describe, expect, it } from 'vitest';
import { describeAlbedoScene, findSourceAlbedo, listAlbedoPictureIds, toPictureTargets } from '../../../src/app/generate/findSourceAlbedo';
import type { PictureRecord, SlotRecord } from '../../../src/projects/records/pictureRecords';

const picture = (id: string, channel: PictureRecord['channel'] = 'albedo'): PictureRecord => ({
  id,
  channel,
  blobKey: `pictures/${id}.png`,
  width: 8,
  height: 8,
  createdAt: '2026-11-20T10:00:00.000Z',
  origin: { kind: 'bake', setId: 's' },
});
const slot = (materialIndex: number, pictureId: string, channel: SlotRecord['channel'] = 'albedo', materialName = `M${materialIndex}`): SlotRecord => ({ materialIndex, materialName, channel, pictureId });
const targets = [{ materialIndex: 0, materialName: 'M0' }, { materialIndex: 1, materialName: 'M1' }];

describe('findSourceAlbedo (normal-map R2 inputs)', () => {
  it('normal-map R2 lists the albedo picture in force per material, null where the model file shows its own texture', () => {
    const project = { pictures: [picture('a'), picture('n', 'normal')], slots: [slot(0, 'a'), slot(1, 'n', 'normal')] };
    expect(listAlbedoPictureIds(project, targets)).toEqual(['a', null]);
  });

  it('normal-map R2 a slot whose picture is gone or whose material name changed does not count', () => {
    const project = { pictures: [picture('a')], slots: [slot(0, 'a'), slot(1, 'gone'), slot(1, 'a', 'albedo', 'Other')] };
    expect(listAlbedoPictureIds(project, targets)).toEqual(['a', null]);
  });

  it('normal-map R2 the source is the one generated albedo on every material', () => {
    const project = { pictures: [picture('a')], slots: [slot(0, 'a'), slot(1, 'a')] };
    expect(findSourceAlbedo(project, targets)?.id).toBe('a');
  });

  it('normal-map R2 there is no source when one material shows an original, two pictures differ, or the model has no materials', () => {
    expect(findSourceAlbedo({ pictures: [picture('a')], slots: [slot(0, 'a')] }, targets)).toBeNull();
    expect(findSourceAlbedo({ pictures: [picture('a'), picture('b')], slots: [slot(0, 'a'), slot(1, 'b')] }, targets)).toBeNull();
    expect(findSourceAlbedo({ pictures: [], slots: [] }, [])).toBeNull();
  });
});

describe('describeAlbedoScene (normal-map R2 inputs)', () => {
  it('normal-map R2 gives the ids per material and the source picture\'s squareness, null without a source', () => {
    const wide = { ...picture('a'), width: 16 };
    expect(describeAlbedoScene({ pictures: [wide], slots: [slot(0, 'a'), slot(1, 'a')] }, targets)).toEqual({ ids: ['a', 'a'], square: false });
    expect(describeAlbedoScene({ pictures: [picture('a')], slots: [slot(0, 'a'), slot(1, 'a')] }, targets)).toEqual({ ids: ['a', 'a'], square: true });
    expect(describeAlbedoScene({ pictures: [picture('a')], slots: [slot(0, 'a')] }, targets)).toEqual({ ids: ['a', null], square: null });
  });

  it('normal-map R10 turns the model\'s materials into the targets a picture is applied to', () => {
    expect(toPictureTargets([{ index: 0, name: 'Body' }, { index: 2, name: 'Trim' }])).toEqual([{ materialIndex: 0, materialName: 'Body' }, { materialIndex: 2, materialName: 'Trim' }]);
  });
});
