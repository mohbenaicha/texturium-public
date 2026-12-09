import { describe, expect, it, vi } from 'vitest';
import type { EnterSetDeps } from '../../../src/app/host/enterSetFlow';
import { SET_KIND_STEPS, setKindStepsOf } from '../../../src/app/host/setKindSteps';
import type { SavedSetRecord } from '../../../src/projects/records/savedSetRecord';
import { sampleNewMaskSet, sampleNewSet } from '../../projects/store/storeFixtures';

const ALBEDO: SavedSetRecord = { ...sampleNewSet('set-1'), schemaVersion: 3, projectId: 'p1' };
const MASK: SavedSetRecord = { ...sampleNewMaskSet('set-1'), schemaVersion: 3, projectId: 'p1' };

describe('SET_KIND_STEPS (mode R31, mask-mode R1, R9, R25)', () => {
  it('mode R31 each kind has its own row, and a record with no kind reads as an albedo set', () => {
    expect(setKindStepsOf(ALBEDO)).toBe(SET_KIND_STEPS.albedo);
    expect(setKindStepsOf(MASK)).toBe(SET_KIND_STEPS.mask);
    expect(setKindStepsOf({} as SavedSetRecord)).toBe(SET_KIND_STEPS.albedo);
  });

  it('mask-mode R1 only the mask row adds words to the saved list', () => {
    expect(SET_KIND_STEPS.albedo.describeRow(ALBEDO)).toBeNull();
    expect(SET_KIND_STEPS.mask.describeRow(MASK)).toEqual({ mark: 'Mask', detail: `${MASK.maskPlan!.components.length} materials` });
  });

  it('mask-mode R25 only a mask set that replaces the current masks is confirmed before a bake', () => {
    const replacing = { ...MASK, maskPlan: { ...MASK.maskPlan!, replaceCurrent: true } };
    expect(SET_KIND_STEPS.mask.confirmsReplace(replacing)).toBe(true);
    expect(SET_KIND_STEPS.mask.confirmsReplace(MASK)).toBe(false);
    expect(SET_KIND_STEPS.albedo.confirmsReplace(replacing)).toBe(false);
  });

  it('mode R31 an albedo entry hands the engine the record itself, nothing after the tiles, and reads nothing', async () => {
    const deps = { store: { loadProject: vi.fn() } } as unknown as EnterSetDeps;
    const entry = await SET_KIND_STEPS.albedo.prepareEntry('p1', ALBEDO, deps);
    expect(entry.engineSet).toBe(ALBEDO);
    expect(entry.sessionTail).toEqual([]);
    expect(deps.store.loadProject).not.toHaveBeenCalled();
  });

  it('projects R18 an albedo start is read at the project texture size, within the renderer maximum', async () => {
    const readAlbedoStart = vi.fn(async () => null);
    const session = { setStart: vi.fn() } as never;
    const renderer = { capabilities: { maxTextureSize: 4096 } } as never;
    await SET_KIND_STEPS.albedo.handStart(ALBEDO, session, { renderer, readAlbedoStart, textureSizePx: 512 });
    await SET_KIND_STEPS.albedo.handStart(ALBEDO, session, { renderer, readAlbedoStart, textureSizePx: 8192 });
    expect(readAlbedoStart.mock.calls).toEqual([[512], [4096]]);
  });

  it('mask-mode R9 a mask entry releases the underlay it read only when asked to', async () => {
    const bitmap = { close: vi.fn() };
    const project = { pictures: [{ id: 'a', channel: 'albedo', blobKey: 'pictures/a.png' }], slots: [{ materialIndex: 0, materialName: 'm', channel: 'albedo', pictureId: 'a' }] };
    const deps = {
      store: { loadProject: async () => ({ ok: true, value: project }), readBlob: async () => new Blob(['png']) },
      materials: [{ index: 0 }],
      decodeImage: async () => bitmap,
    } as unknown as EnterSetDeps;
    const entry = await SET_KIND_STEPS.mask.prepareEntry('p1', MASK, deps);
    expect(entry.sessionTail).toEqual([{}, { underlay: bitmap }]);
    expect(bitmap.close).not.toHaveBeenCalled();
    entry.releaseUnused();
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });
});
