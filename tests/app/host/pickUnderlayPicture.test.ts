import { describe, expect, it } from 'vitest';
import { pickUnderlayPicture } from '../../../src/app/host/pickUnderlayPicture';
import type { PictureRecord, SlotRecord } from '../../../src/projects/records/pictureRecords';

const picture = (id: string): PictureRecord => ({ id, channel: 'albedo', blobKey: `pictures/${id}.png`, width: 64, height: 64, createdAt: '2026-11-20T10:00:00.000Z', origin: { kind: 'bake', setId: 's' } });
const slot = (materialIndex: number, pictureId: string, channel: SlotRecord['channel'] = 'albedo'): SlotRecord => ({ materialIndex, materialName: `m${materialIndex}`, channel, pictureId });
const materials = (count: number) => Array.from({ length: count }, (_, index) => ({ index, name: `m${index}` }));

describe('pickUnderlayPicture (mask-mode R9)', () => {
  it('mask-mode R9 every material showing the same albedo picture makes that picture the underlay', () => {
    const project = { pictures: [picture('a')], slots: [slot(0, 'a'), slot(1, 'a')] };
    expect(pickUnderlayPicture(project, materials(2))?.id).toBe('a');
  });

  it('mask-mode R9 a material with no albedo override has none to show, so there is no underlay', () => {
    expect(pickUnderlayPicture({ pictures: [picture('a')], slots: [slot(0, 'a')] }, materials(2))).toBeNull();
    expect(pickUnderlayPicture({ pictures: [], slots: [] }, materials(1))).toBeNull();
  });

  it('mask-mode R9 materials showing different albedo pictures have no single albedo, so there is no underlay', () => {
    expect(pickUnderlayPicture({ pictures: [picture('a'), picture('b')], slots: [slot(0, 'a'), slot(1, 'b')] }, materials(2))).toBeNull();
  });

  it('mask-mode R9 slots of other channels do not count', () => {
    const project = { pictures: [picture('a'), picture('r')], slots: [slot(0, 'a'), slot(0, 'r', 'rough')] };
    expect(pickUnderlayPicture(project, materials(1))?.id).toBe('a');
  });

  it('mask-mode R9 a slot naming a picture the project no longer holds gives no underlay', () => {
    expect(pickUnderlayPicture({ pictures: [], slots: [slot(0, 'gone')] }, materials(1))).toBeNull();
  });

  it('mask-mode R9 a model without materials has no underlay', () => {
    expect(pickUnderlayPicture({ pictures: [picture('a')], slots: [slot(0, 'a')] }, [])).toBeNull();
  });
});
