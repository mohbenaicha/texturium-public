import { useEffect, useState } from 'react';
import type { ProjectStore } from '../projects/ProjectStore';
import type { ProjectRecord } from '../projects/records/projectRecords';
import type { Viewport } from '../viewport';

export type ModelViewport = Pick<Viewport, 'loadModelAsset'>;

export interface ProjectModelState {
  project: ProjectRecord | null;
  error: string | null;
}

/**
 * Opens a project in the viewport: reads the record, then its stored model, and shows the model.
 * Waits for the viewport, and does nothing more once the view has been left.
 */
export function useProjectModel(store: Pick<ProjectStore, 'loadProject' | 'readBlob'>, projectId: string, viewport: ModelViewport | null): ProjectModelState {
  const [state, setState] = useState<ProjectModelState>({ project: null, error: null });

  useEffect(() => {
    if (viewport === null) return;
    let cancelled = false;
    const show = async (): Promise<void> => {
      const loaded = await store.loadProject(projectId);
      if (cancelled) return;
      if (!loaded.ok) return setState({ project: null, error: loaded.error.message });
      const project = loaded.value;
      const blob = await store.readBlob(projectId, project.modelBlobKey);
      if (cancelled) return;
      if (blob === null) return setState({ project, error: 'The model file for this project is missing.' });
      const bytes = await blob.arrayBuffer();
      if (cancelled) return;
      const shown = await viewport.loadModelAsset(bytes);
      if (cancelled) return;
      setState({ project, error: shown.ok ? null : shown.error.message });
    };
    void show();
    return () => {
      cancelled = true;
    };
  }, [store, projectId, viewport]);

  return state;
}
