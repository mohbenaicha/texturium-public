import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProjectStore } from '../projects/ProjectStore';
import type { ProjectRecord } from '../projects/records/projectRecords';
import type { ModelMaterialRecord } from '../viewport';
import { downloadModel } from './downloadModel';

type ModelProject = Pick<ProjectRecord, 'id' | 'name' | 'modelBlobKey' | 'pictures' | 'slots'>;

interface ModelDownloadOptions {
  store: Pick<ProjectStore, 'readBlob'>;
  project: ModelProject | null; // null: no model is shown
  materials: readonly ModelMaterialRecord[] | null;
  blockReason: string | null; // why a set or a running task keeps it off
  download?: typeof downloadModel;
}

interface ModelDownload {
  downloading: boolean;
  message: string | null; // the last failure; cleared when the next download starts
  disabledReason: string | null;
  start(): Promise<void>;
}

/** Textures R15, R16: the state behind the Download model button. One download at a time; it also works in a project open read-only. */
export function useModelDownload({ store, project, materials, blockReason, download = downloadModel }: ModelDownloadOptions): ModelDownload {
  const [downloading, setDownloading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const disabledReason = project === null || materials === null ? 'The model is not shown yet.' : blockReason;

  const start = useCallback(async (): Promise<void> => {
    if (project === null || materials === null || blockReason !== null || running.current) return;
    running.current = true;
    setDownloading(true);
    setMessage(null);
    const outcome = await download({ store, project, materials });
    running.current = false;
    if (!mounted.current) return;
    setDownloading(false);
    setMessage(outcome.ok ? null : outcome.message);
  }, [store, project, materials, blockReason, download]);

  return { downloading, message, disabledReason, start };
}
