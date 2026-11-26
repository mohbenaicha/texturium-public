import { useEffect, useRef, useState } from 'react';
import type { StoreApi } from 'zustand';
import type { GenerateState, SavedPanelSettings } from '../../generation';
import { createDebouncedSaver, type DebouncedSaver } from '../../projects/autosave/debouncedSaver';
import { flushOnTabHide } from '../../projects/autosave/flushOnTabHide';
import { REFERENCE_ORIGINALS_PREFIX, referenceBlobKey, referenceOriginalBlobKey } from '../../projects/records/blobKeys';
import type { ProjectStore } from '../../projects/ProjectStore';
import { panelSettingsFromRecord, recordFromPanelSettings, runAfterEarlierWrites } from './generateSettingsSync';

export interface GenerateSettingsSyncOptions {
  store: Pick<ProjectStore, 'loadProject' | 'saveProject' | 'readBlob' | 'writeBlob' | 'deleteBlob'>;
  projectId: string;
  panel: StoreApi<GenerateState>;
  ready: boolean; // the model list has been set (useGeneratePanelFeed), so a saved model can be settled against it
  canWrite: boolean;
  onFull: () => void; // the disk is full or unavailable: the app shows the quota warning
  delayMs?: number;
}

const WATCHED = ['prompt', 'references', 'channel', 'normalDetail', 'provider', 'modelId', 'resolutionKey', 'atlasKey', 'atlasRender', 'tileBorder', 'quality', 'mode', 'customPlan', 'customSetups'] as const;
const snapshotOf = (state: GenerateState): SavedPanelSettings => ({
  prompt: state.prompt,
  references: state.references,
  channel: state.channel,
  normalDetail: state.normalDetail,
  provider: state.provider,
  modelId: state.modelId,
  resolutionKey: state.resolutionKey,
  atlasKey: state.atlasKey,
  atlasRender: state.atlasRender,
  tileBorder: state.tileBorder,
  quality: state.quality,
  mode: state.mode,
  customPlan: state.customPlan,
  customSetups: state.customSetups,
});

/**
 * Generate R22: fills the panel from the project's saved prompt, references and settings when the project opens (after the model list is set),
 * and saves them back when they change, never more often than the delay, at once when the page is hidden or the project is left.
 */
export function useGenerateSettingsSync({ store, projectId, panel, ready, canWrite, onFull, delayMs }: GenerateSettingsSyncOptions): { seeded: boolean; failure: string | null; flush: () => Promise<void> } {
  const [seeded, setSeeded] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const saver = useRef<DebouncedSaver<SavedPanelSettings> | null>(null);
  const canWriteNow = useRef(canWrite);
  const onFullNow = useRef(onFull);
  canWriteNow.current = canWrite;
  onFullNow.current = onFull;

  useEffect(() => {
    if (!ready) return;
    setSeeded(false); // another project's fields are not this one's
    setFailure(null);
    let live = true;
    let stopped: (() => void) | null = null;

    const start = async (): Promise<void> => {
      const loaded = await store.loadProject(projectId);
      if (!live) return;
      if (!loaded.ok) {
        setFailure(loaded.error.message); // the stored settings are unknown: the panel stays away, so nothing of the last project is sent or saved here
        return;
      }
      const written = new Map<string, Blob>(); // reference files already in the project, by key; a replaced picture is a different Blob object (reference-editor D15)
      const files = new Map<string, Blob>();
      await Promise.all(
        loaded.value.generate.referenceImages.flatMap(({ blobKey, originalBlobKey }) => (originalBlobKey === undefined ? [blobKey] : [blobKey, originalBlobKey])).map(async (key) => {
          const blob = await store.readBlob(projectId, key);
          if (blob !== null) files.set(key, blob);
        }),
      );
      if (!live) return;
      const { settings, missing } = panelSettingsFromRecord(loaded.value.generate, (key) => files.get(key) ?? null);
      const unreadable = loaded.value.generate.referenceImages.filter((record) => missing.includes(record.id)); // kept in every save, so a failed read does not erase them
      for (const [key, blob] of files) written.set(key, blob);
      const state = panel.getState();
      state.clearRun();
      state.clearUnwrap();
      state.restoreSettings(settings);
      state.setNotice(missing.length === 0 ? null : 'Some saved reference images could not be read and are not shown.');
      setSeeded(true);

      const debounced = createDebouncedSaver<SavedPanelSettings>({
        ...(delayMs === undefined ? {} : { delayMs }),
        onFailure: (error) => {
          if (error.code === 'quota-exceeded' || error.code === 'storage-unavailable') onFullNow.current();
        },
        write(entries) {
          const latest = entries[entries.length - 1]?.value;
          if (latest === undefined) return Promise.resolve({ ok: true, value: undefined });
          return runAfterEarlierWrites(projectId, async () => {
            if (!canWriteNow.current) return { ok: true, value: undefined };
            const wanted = new Set<string>();
            for (const { id, blob, original } of latest.references) {
              // reference-editor R17 write order: the original first, then the picture, then the record, so a crash never loses the unedited bytes
              const files: [string, Blob][] = original === undefined ? [] : [[referenceOriginalBlobKey(id), original.blob]];
              files.push([referenceBlobKey(id), blob]);
              for (const [key, file] of files) {
                wanted.add(key);
                if (written.get(key) === file) continue;
                const put = await store.writeBlob(projectId, key, file);
                if (!put.ok) return put;
                written.set(key, file);
              }
            }
            const stored = await store.loadProject(projectId);
            if (!stored.ok) return stored;
            const saved = await store.saveProject({ ...stored.value, generate: recordFromPanelSettings(latest, stored.value.generate, unreadable) });
            if (!saved.ok) return saved;
            for (const key of [...written.keys()]) { // an original that is no longer wanted (restored or removed) goes after the record stops pointing at it
              if (!key.startsWith(REFERENCE_ORIGINALS_PREFIX) || wanted.has(key)) continue;
              if ((await store.deleteBlob(projectId, key)).ok) written.delete(key);
            }
            return saved;
          });
        },
      });
      saver.current = debounced;
      const stopHideFlush = flushOnTabHide(debounced);
      const stopWatching = panel.subscribe((next, previous) => {
        if (WATCHED.some((field) => next[field] !== previous[field])) debounced.queue('generate', snapshotOf(next));
      });
      stopped = () => {
        stopWatching();
        stopHideFlush();
        saver.current = null;
        void debounced.flush().then(() => debounced.dispose());
      };
    };
    void start();

    return () => {
      live = false;
      stopped?.();
    };
  }, [store, projectId, panel, ready, delayMs]);

  return { seeded, failure, flush: async () => void (await saver.current?.flush()) };
}
