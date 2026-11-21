import type { ReferenceImage, SavedPanelSettings } from '../../generation';
import { referenceBlobKey } from '../../projects/records/blobKeys';
import type { GenerateSettingsRecord, ReferenceImageRecord } from '../../projects/records/projectRecords';

const earlierWrites = new Map<string, Promise<unknown>>();

/** Generate R22: runs `work` once every earlier write for the project has ended, so a slow save from a visit that was left cannot land after a newer visit's. */
export function runAfterEarlierWrites<T>(projectId: string, work: () => Promise<T>): Promise<T> {
  const turn = (earlierWrites.get(projectId) ?? Promise.resolve()).then(work, work);
  const settled = turn.then(
    () => undefined,
    () => undefined,
  );
  earlierWrites.set(projectId, settled);
  void settled.then(() => {
    if (earlierWrites.get(projectId) === settled) earlierWrites.delete(projectId);
  });
  return turn;
}

/**
 * Generate R22: the project's `generate` record for the panel's current fields. A choice not made yet keeps the stored value, so the record stays complete.
 * `unreadable` are stored references whose file could not be read when the project opened: they stay in the record, so a failed read does not erase them.
 */
export function recordFromPanelSettings(panel: SavedPanelSettings, stored: GenerateSettingsRecord, unreadable: readonly ReferenceImageRecord[] = []): GenerateSettingsRecord {
  const shown = panel.references.map(({ id, name, width, height }) => ({ id, blobKey: referenceBlobKey(id), name, width, height }));
  return {
    prompt: panel.prompt,
    referenceImages: [...shown, ...unreadable.filter((record) => !shown.some((reference) => reference.id === record.id))],
    channel: panel.channel ?? stored.channel,
    normalDetail: panel.normalDetail ?? stored.normalDetail,
    provider: panel.provider ?? stored.provider,
    modelId: panel.modelId ?? stored.modelId,
    resolutionKey: panel.resolutionKey ?? stored.resolutionKey,
    atlasKey: panel.atlasKey,
    atlasRender: panel.atlasRender,
    tileBorder: panel.tileBorder,
    quality: panel.quality ?? stored.quality,
    mode: panel.mode ?? stored.mode,
    customPlan: panel.customPlan === undefined ? stored.customPlan : panel.customPlan,
    customSetups: panel.customSetups ?? stored.customSetups,
  };
}

/** The panel's fields for a stored record, with the reference files `readFile` could find in order; `missing` names the references whose file is gone. */
export function panelSettingsFromRecord(record: GenerateSettingsRecord, readFile: (blobKey: string) => Blob | null): { settings: SavedPanelSettings; missing: string[] } {
  const references: ReferenceImage[] = [];
  const missing: string[] = [];
  for (const { id, blobKey, name, width, height } of record.referenceImages) {
    const blob = readFile(blobKey);
    if (blob === null) missing.push(id);
    else references.push({ id, name, width, height, blob });
  }
  const settings: SavedPanelSettings = {
    prompt: record.prompt,
    references,
    channel: record.channel,
    normalDetail: record.normalDetail,
    provider: record.provider,
    modelId: record.modelId,
    resolutionKey: record.resolutionKey,
    atlasKey: record.atlasKey,
    atlasRender: record.atlasRender,
    tileBorder: record.tileBorder,
    quality: record.quality,
    mode: record.mode,
    customPlan: record.customPlan,
    customSetups: record.customSetups,
  };
  return { settings, missing };
}
