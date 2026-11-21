import { useEffect, useRef, useState } from 'react';
import type { StoreApi } from 'zustand';
import type { GenerateState, SavedPanelSettings } from '../../generation';
import { createDebouncedSaver, type DebouncedSaver } from '../../projects/autosave/debouncedSaver';
import { flushOnTabHide } from '../../projects/autosave/flushOnTabHide';
import { referenceBlobKey } from '../../projects/records/blobKeys';
import type { ProjectStore } from '../../projects/ProjectStore';
import { panelSettingsFromRecord, recordFromPanelSettings, runAfterEarlierWrites } from './generateSettingsSync';

export interface GenerateSettingsSyncOptions {
  store: Pick<ProjectStore, 'loadProject' | 'saveProject' | 'readBlob' | 'writeBlob'>;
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
      const written = new Set<string>(); // reference files already in the project
      const files = new Map<string, Blob>();
      await Promise.all(
        loaded.value.generate.referenceImages.map(async ({ blobKey }) => {
          const blob = await store.readBlob(projectId, blobKey);
          if (blob !== null) files.set(blobKey, blob);
        }),
      );
      if (!live) return;
      const { settings, missing } = panelSettingsFromRecord(loaded.value.generate, (key) => files.get(key) ?? null);
      const unreadable = loaded.value.generate.referenceImages.filter((record) => missing.includes(record.id)); // kept in every save, so a failed read does not erase them
      for (const key of files.keys()) written.add(key);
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
            for (const { id, blob } of latest.references) {
              const key = referenceBlobKey(id);
              if (written.has(key)) continue;
              const put = await store.writeBlob(projectId, key, blob);
              if (!put.ok) return put;
              written.add(key);
            }
            const stored = await store.loadProject(projectId);
            if (!stored.ok) return stored;
            return store.saveProject({ ...stored.value, generate: recordFromPanelSettings(latest, stored.value.generate, unreadable) });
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
