import { describe, expect, it } from 'vitest';
import { panelSettingsFromRecord, recordFromPanelSettings, runAfterEarlierWrites } from '../../../src/app/host/generateSettingsSync';
import type { ReferenceImage, SavedPanelSettings } from '../../../src/generation';
import { referenceBlobKey } from '../../../src/projects/records/blobKeys';
import type { GenerateSettingsRecord } from '../../../src/projects/records/projectRecords';

const base: GenerateSettingsRecord = {
  prompt: 'old',
  referenceImages: [],
  channel: 'albedo',
  normalDetail: 2,
  provider: 'gemini',
  modelId: 'gemini-3-pro-image',
  resolutionKey: '2K',
  atlasKey: '2K',
  atlasRender: 'grey',
  tileBorder: true,
  quality: 'medium',
  mode: 'standard',
  customPlan: null,
  customSetups: [],
};
const reference = (id: string): ReferenceImage => ({ id, name: `${id}.png`, width: 8, height: 4, blob: new Blob([id]) });
const panel = (patch: Partial<SavedPanelSettings> = {}): SavedPanelSettings => ({
  prompt: 'new',
  references: [reference('r1')],
  provider: 'openai',
  modelId: 'gpt-image-2.5-sunburst',
  resolutionKey: '4K',
  atlasKey: '1K',
  atlasRender: 'grey',
  tileBorder: true,
  quality: 'high',
  mode: 'standard',
  customPlan: null,
  ...patch,
});

describe('recordFromPanelSettings (R22)', () => {
  it('R22 the record takes the panel\'s prompt, model, sizes and quality, and describes each reference with its file key', () => {
    expect(recordFromPanelSettings(panel(), base)).toEqual({
      prompt: 'new',
      referenceImages: [{ id: 'r1', blobKey: referenceBlobKey('r1'), name: 'r1.png', width: 8, height: 4 }],
      channel: 'albedo',
      normalDetail: 2,
      provider: 'openai',
      modelId: 'gpt-image-2.5-sunburst',
      resolutionKey: '4K',
      atlasKey: '1K',
      atlasRender: 'grey',
      tileBorder: true,
      quality: 'high',
      mode: 'standard',
      customPlan: null,
      customSetups: [],
    });
  });

  it('custom R28 the mode and the active plan go into the record and come back out', () => {
    const settings = { provider: 'openai' as const, modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K' as const, quality: 'low' };
    const plan = { sheets: [{ cameras: [0, 1], settings }], aux: { settings } };
    const saved = recordFromPanelSettings(panel({ mode: 'custom', customPlan: plan }), base);
    expect(saved).toMatchObject({ mode: 'custom', customPlan: plan });
    expect(panelSettingsFromRecord(saved, () => null).settings).toMatchObject({ mode: 'custom', customPlan: plan });
  });

  it('custom-cameras R7 saved setups are not panel settings: the record keeps the list it holds and the panel is not filled from it', () => {
    const settings = { provider: 'openai' as const, modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K' as const, quality: 'low' };
    const held = [{ name: 'Mine', plan: { sheets: [{ cameras: [0], settings }], aux: null } }];
    const saved = recordFromPanelSettings(panel(), { ...base, customSetups: held });
    expect(saved.customSetups).toEqual(held);
    expect(panelSettingsFromRecord(saved, () => null).settings).not.toHaveProperty('customSetups');
  });

  it('normal-map R1 the chosen channel and normal-map R5 the Detail go into the record and come back out', () => {
    const saved = recordFromPanelSettings(panel({ channel: 'normal', normalDetail: 4 }), base);
    expect(saved).toMatchObject({ channel: 'normal', normalDetail: 4 });
    expect(panelSettingsFromRecord(saved, () => null).settings).toMatchObject({ channel: 'normal', normalDetail: 4 });
    const metal = recordFromPanelSettings(panel({ channel: 'metal-rough' }), base);
    expect(panelSettingsFromRecord(metal, () => null).settings.channel).toBe('metal-rough');
  });

  it('normal-map R1 a panel that does not say keeps the stored channel and Detail', () => {
    const stored = { ...base, channel: 'normal' as const, normalDetail: 3 as const };
    expect(recordFromPanelSettings(panel(), stored)).toMatchObject({ channel: 'normal', normalDetail: 3 });
  });

  it('R22 a choice the panel has not made yet keeps the stored value, so the record is always complete', () => {
    const record = recordFromPanelSettings(panel({ provider: null, modelId: null, resolutionKey: null, quality: null }), base);
    expect(record).toMatchObject({ provider: 'gemini', modelId: 'gemini-3-pro-image', resolutionKey: '2K', quality: 'medium', prompt: 'new' });
  });

  it('R22 the file key of a reference is safe and different for each reference', () => {
    expect(referenceBlobKey('a')).not.toBe(referenceBlobKey('b'));
    expect(referenceBlobKey('a')).toMatch(/^references\/[^\\]+$/);
  });

  it('R22 ids that differ only in characters the key cannot hold still get different keys', () => {
    const ids = ['a b.png:100:123', 'a_b.png:100:123', 'a:b.png:100:123', 'a/b.png:100:123', 'a_20_b.png:100:123'];
    expect(new Set(ids.map(referenceBlobKey)).size).toBe(ids.length);
    for (const id of ids) expect(referenceBlobKey(id)).toMatch(/^references\/[A-Za-z0-9._-]+$/);
  });

  it('R22 stored references whose file was unreadable stay in the record unless the panel has the same id again', () => {
    const lost = { id: 'lost', blobKey: referenceBlobKey('lost'), name: 'lost.png', width: 2, height: 2 };
    const again = { id: 'r1', blobKey: referenceBlobKey('r1'), name: 'r1.png', width: 8, height: 4 };
    const record = recordFromPanelSettings(panel({ references: [{ id: 'r1', name: 'r1.png', width: 8, height: 4, blob: new Blob() }] }), base, [lost, again]);
    expect(record.referenceImages.map((reference) => reference.id)).toEqual(['r1', 'lost']);
  });

  it('R22 writes for one project run one after the other, in the order they were asked', async () => {
    const order: string[] = [];
    let release: () => void = () => undefined;
    const slow = runAfterEarlierWrites('pa', async () => {
      await new Promise<void>((resolve) => (release = resolve));
      order.push('first');
    });
    const quick = runAfterEarlierWrites('pa', async () => void order.push('second'));
    const other = runAfterEarlierWrites('pb', async () => void order.push('other project'));
    await other;
    expect(order).toEqual(['other project']);
    release();
    await Promise.all([slow, quick]);
    expect(order).toEqual(['other project', 'first', 'second']);
  });

  it('R22 a failed write does not stop the ones after it', async () => {
    const failing = runAfterEarlierWrites('pc', async () => {
      throw new Error('boom');
    });
    await expect(failing).rejects.toThrow('boom');
    await expect(runAfterEarlierWrites('pc', async () => 'next')).resolves.toBe('next');
  });
});

describe('panelSettingsFromRecord (R22)', () => {
  it('R22 gives the panel the record\'s fields and the reference files it could read, in order, and names those it could not', () => {
    const record: GenerateSettingsRecord = {
      ...base,
      prompt: 'hello',
      referenceImages: [
        { id: 'a', blobKey: 'references/a', name: 'a.png', width: 2, height: 2 },
        { id: 'b', blobKey: 'references/b', name: 'b.png', width: 3, height: 3 },
        { id: 'c', blobKey: 'references/c', name: 'c.png', width: 4, height: 4 },
      ],
    };
    const files = new Map<string, Blob>([['references/a', new Blob(['a'])], ['references/c', new Blob(['c'])]]);
    const { settings, missing } = panelSettingsFromRecord(record, (key) => files.get(key) ?? null);
    expect(settings).toMatchObject({ prompt: 'hello', provider: 'gemini', modelId: 'gemini-3-pro-image', resolutionKey: '2K', atlasKey: '2K', quality: 'medium' });
    expect(settings.references.map((item) => item.id)).toEqual(['a', 'c']);
    expect(settings.references[0]).toMatchObject({ name: 'a.png', width: 2, height: 2 });
    expect(missing).toEqual(['b']);
  });
});

describe('atlas render in the saved settings (R37)', () => {
  it('R37 the record from the panel keeps the render and the panel from the record gets it back', () => {
    const record = recordFromPanelSettings(panel({ atlasRender: 'viewport' }), base);
    expect(record.atlasRender).toBe('viewport');
    expect(panelSettingsFromRecord(record, () => null).settings.atlasRender).toBe('viewport');
  });
});
