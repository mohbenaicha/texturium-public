import { describe, expect, it } from 'vitest';
import { panelSettingsFromRecord, recordFromPanelSettings } from '../../../src/app/host/generateSettingsSync';
import { readProjectRecord } from '../../../src/projects/records/readProjectRecord';
import type { GenerateSettingsRecord } from '../../../src/projects/records/projectRecords';

const stored = { prompt: '', referenceImages: [], channel: 'albedo', normalDetail: 2, provider: 'gemini', modelId: 'm', resolutionKey: '1K', atlasKey: '2K', atlasRender: 'grey', tileBorder: true, quality: 'low', mode: 'standard', customPlan: null, customSetups: [] } as unknown as GenerateSettingsRecord;
const read = () => null;

describe('the saved Upscale choice (upscale R2)', () => {
  it('TestR2_2x_is_stored_and_read_back_into_the_panel', () => {
    const { settings } = panelSettingsFromRecord({ ...stored, upscale: '2x' }, read);
    expect(settings.upscale).toBe('2x');
    expect(recordFromPanelSettings(settings, stored).upscale).toBe('2x');
  });

  it('TestR2_a_record_without_it_reads_as_none_and_None_stores_nothing', () => {
    const { settings } = panelSettingsFromRecord(stored, read);
    expect(settings.upscale).toBe('none');
    expect(recordFromPanelSettings({ ...settings, upscale: 'none' }, { ...stored, upscale: '2x' })).not.toHaveProperty('upscale');
  });

  it('TestR2_the_project_reader_keeps_2x_and_drops_anything_else', () => {
    const project = (generate: unknown) => ({ schemaVersion: 5, id: 'p', name: 'n', createdAt: '2026-12-03T00:00:00.000Z', updatedAt: '2026-12-03T00:00:00.000Z', mesh: { id: 'm', name: 'cube', vertexCount: 3, triangleCount: 1, uvSource: 'file' }, modelBlobKey: 'k', pictures: [], slots: [], setIds: [], generate });
    const upscaleOf = (value: unknown) => {
      try {
        return readProjectRecord(project({ ...stored, upscale: value }) as never).generate.upscale;
      } catch (error) {
        return error;
      }
    };
    expect(upscaleOf('2x')).toBe('2x');
    expect(upscaleOf('4x')).toBeUndefined();
  });
});
