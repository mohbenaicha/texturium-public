import type { ReferenceImage, SavedPanelSettings } from '../../generation';
import { referenceBlobKey, referenceOriginalBlobKey } from '../../projects/records/blobKeys';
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
  const shown = panel.references.map(({ id, name, width, height, original }): ReferenceImageRecord => ({
    id,
    blobKey: referenceBlobKey(id),
    name,
    width,
    height,
    ...(original === undefined ? {} : { originalBlobKey: referenceOriginalBlobKey(id), originalWidth: original.width, originalHeight: original.height }), // reference-editor R17
  }));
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
    customSetups: stored.customSetups, // custom-cameras R7: app-wide, so the project keeps what it holds until it is opened (R6)
    ...((panel.upscale ?? stored.upscale) === '2x' ? { upscale: '2x' as const } : {}), // upscale R2
  };
}

/** The panel's fields for a stored record, with the reference files `readFile` could find in order; `missing` names the references whose file is gone. */
export function panelSettingsFromRecord(record: GenerateSettingsRecord, readFile: (blobKey: string) => Blob | null): { settings: SavedPanelSettings; missing: string[] } {
  const references: ReferenceImage[] = [];
  const missing: string[] = [];
  for (const { id, blobKey, name, width, height, originalBlobKey, originalWidth, originalHeight } of record.referenceImages) {
    const blob = readFile(blobKey);
    if (blob === null) { missing.push(id); continue; }
    const originalBlob = originalBlobKey === undefined ? null : readFile(originalBlobKey);
    const original = originalBlob === null || originalWidth === undefined || originalHeight === undefined ? undefined : { blob: originalBlob, mime: originalBlob.type, width: originalWidth, height: originalHeight };
    references.push({ id, name, width, height, blob, ...(original === undefined ? {} : { original }) }); // an unreadable original reads as a pristine picture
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
    upscale: record.upscale ?? 'none',
  };
  return { settings, missing };
}
