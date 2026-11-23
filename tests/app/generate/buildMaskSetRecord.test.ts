import { describe, expect, it } from 'vitest';
import { buildMaskSetRecord, type MaskSetParts } from '../../../src/app/generate/buildMaskSetRecord';
import { SET_SCHEMA_VERSION, migrateSavedSetRecord } from '../../../src/projects/records/savedSetRecord';
import { roundTripped } from '../../projects/projectFixtures';
import { sampleNewSet } from '../../projects/store/storeFixtures';

const base = sampleNewSet('set-1');
const components = [
  { name: 'Wood', description: 'oak planks', location: 'front: base' },
  { name: 'Steel', description: 'brushed band', location: 'top: rim' },
  { name: 'Cloth', description: 'red cloth', location: 'back: all' },
];

function parts(patch: Partial<MaskSetParts> = {}): MaskSetParts {
  const imageRecord: Omit<(typeof base.images)[number], 'blobKey'> & { blobKey?: string } = { ...base.images[0]! };
  delete imageRecord.blobKey;
  return {
    setId: 'set-1',
    createdAt: '2026-11-20T10:00:00.000Z',
    userPrompt: '  a worn chest  ',
    describeModelId: 'gpt-describe',
    provider: 'openai',
    modelId: 'gpt-image-2.5',
    resolutionKey: base.sheetRequests[0]!.resolutionKey,
    quality: 'low',
    components,
    matches: null,
    albedoPictureId: 'pic-1',
    atlas: base.atlases[0]!,
    cameras: base.cameras.map((camera) => ({ ...camera, imageIndex: null })),
    selection: { ...base.selection, auxCameraIds: ['aux-1'], requiredAuxCount: 1 },
    imageRecord,
    layerValues: base.layerValues,
    ...patch,
  };
}

describe('buildMaskSetRecord replaceCurrent (mask-mode R25)', () => {
  it('mask-mode R25 the plan keeps replaceCurrent when asked, drops it when not, and it survives a save and a read', () => {
    const on = buildMaskSetRecord(parts({ replaceCurrent: true }));
    expect(on.maskPlan?.replaceCurrent).toBe(true);
    const readBack = (set: ReturnType<typeof buildMaskSetRecord>) => {
      const read = migrateSavedSetRecord(roundTripped({ ...set, schemaVersion: SET_SCHEMA_VERSION, projectId: 'p1' }));
      if (!read.ok) throw new Error(read.error.message);
      return read.value.maskPlan;
    };
    expect(readBack(on)?.replaceCurrent).toBe(true);
    const off = buildMaskSetRecord(parts());
    expect('replaceCurrent' in off.maskPlan!).toBe(false);
    expect(readBack(buildMaskSetRecord(parts({ replaceCurrent: false })))?.replaceCurrent).toBeUndefined();
  });
});

describe('buildMaskSetRecord (mask-generation R15)', () => {
  it('mask-generation R15 the set is of kind mask with its one image, every camera on image 0, no auxiliary view and no enhanced prompt', () => {
    const set = buildMaskSetRecord(parts());
    expect(set.kind).toBe('mask');
    expect(set.enhancedPrompt).toBeUndefined();
    expect(set.cameras.every((camera) => camera.imageIndex === 0)).toBe(true);
    expect(set.images).toHaveLength(1);
    expect(set.images[0]!.blobKey).toContain('set-1');
    expect(set.selection.auxCameraIds).toEqual([]);
    expect(set.selection.requiredAuxCount).toBe(0);
    expect(set.status).toBe('ready');
  });

  it('mask-generation R8, R15 component k keeps palette entry k and the plan names the source albedo, the describe model and the trimmed prompt', () => {
    const plan = buildMaskSetRecord(parts()).maskPlan!;
    expect(plan.components).toEqual(components.map((component) => ({ ...component, id: expect.any(String) })));
    expect(new Set(plan.components.map((component) => component.id)).size).toBe(components.length); // mask-mode R27: minted, distinct
    expect(plan.palette.map((entry) => entry.label)).toEqual([0, 1, 2]);
    expect(plan.albedoPictureId).toBe('pic-1');
    expect(plan.describeModelId).toBe('gpt-describe');
    expect(plan.userPrompt).toBe('a worn chest');
    expect(plan.matches).toBeUndefined();
  });

  it('mask-generation R12, R15 matches are in the plan only when they were ready', () => {
    const matches = components.map(() => ({ material: 'Generic', top3: [], kind: 'keyword' as const }));
    expect(buildMaskSetRecord(parts({ matches })).maskPlan!.matches).toEqual(matches);
  });

  it('mask-generation R15 the record is one the store reads back', () => {
    const set = roundTripped({ ...buildMaskSetRecord(parts()), schemaVersion: SET_SCHEMA_VERSION, projectId: 'p1' });
    const read = migrateSavedSetRecord(set);
    expect(read.ok ? '' : read.error.message).toBe('');
  });
});
