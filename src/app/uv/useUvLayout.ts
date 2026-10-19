import { useEffect, useState } from 'react';
import type { LoadedModel, Result, UvOverlapReport } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { ProjectRecord } from '../../projects/records/projectRecords';
import { readUvLayout, type UvLayout } from './readUvLayout';

export type UvLayoutState = { status: 'idle' } | { status: 'loading' } | { status: 'ready'; layout: UvLayout } | { status: 'failed'; message: string };

export interface UseUvLayoutOptions {
  active: boolean; // the UV tab is the one shown
  store: Pick<ProjectStore, 'readBlob'>;
  project: Pick<ProjectRecord, 'id' | 'modelBlobKey'> | null;
  loadModel: (glb: ArrayBuffer) => Promise<Result<LoadedModel>>;
  checkUvOverlap: (model: LoadedModel) => UvOverlapReport;
}

// Reads the project's UV layout the first time the UV tab is shown, and again when the project changes.
export function useUvLayout({ active, store, project, loadModel, checkUvOverlap }: UseUvLayoutOptions): UvLayoutState {
  const [loaded, setLoaded] = useState<{ projectId: string; state: UvLayoutState } | null>(null);
  const [requestedFor, setRequestedFor] = useState<string | null>(null); // the project whose layout was asked for; stays set when the tab is left
  const projectId = project?.id ?? null;
  const modelBlobKey = project?.modelBlobKey ?? null;
  if (active && projectId !== null && requestedFor !== projectId) setRequestedFor(projectId);
  const target = requestedFor === projectId ? projectId : null;

  useEffect(() => {
    if (target === null || modelBlobKey === null) return undefined;
    const id = target;
    let cancelled = false;
    const finish = (state: UvLayoutState): void => {
      if (!cancelled) setLoaded({ projectId: id, state });
    };
    const read = async (): Promise<void> => {
      finish({ status: 'loading' });
      const blob = await store.readBlob(id, modelBlobKey);
      if (cancelled) return;
      if (blob === null) return finish({ status: 'failed', message: 'The model file for this project is missing.' });
      const bytes = await blob.arrayBuffer();
      if (cancelled) return;
      const model = await loadModel(bytes);
      if (cancelled) return;
      finish(model.ok ? { status: 'ready', layout: readUvLayout(model.value, checkUvOverlap) } : { status: 'failed', message: model.error.message });
    };
    read().catch(() => finish({ status: 'failed', message: 'The UV layout could not be read.' }));
    return () => {
      cancelled = true;
    };
  }, [target, modelBlobKey, store, loadModel, checkUvOverlap]);

  return loaded !== null && loaded.projectId === projectId ? loaded.state : { status: 'idle' };
}
