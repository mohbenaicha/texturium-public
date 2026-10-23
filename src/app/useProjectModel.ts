import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProjectStore } from '../projects/ProjectStore';
import type { ProjectRecord } from '../projects/records/projectRecords';
import type { ModelTextureRecord, Viewport } from '../viewport';
import { listBakedTextures } from './textures/listBakedTextures';

export type ModelViewport = Pick<Viewport, 'loadModelAsset'>;

export interface ProjectModelState {
  project: ProjectRecord | null;
  error: string | null;
  textures: ModelTextureRecord[] | null; // the shown model's pictures, then the project's baked textures; null until the model is shown
}

export interface ProjectModel extends ProjectModelState {
  reload: () => Promise<string | null>; // reads the project and its model again (after a bake or a model swap); settles when the model is shown (null) or could not be (the message)
}

/**
 * Opens a project in the viewport: reads the record, then its stored model, and shows the model.
 * Waits for the viewport, and does nothing more once the view has been left.
 */
export function useProjectModel(store: Pick<ProjectStore, 'loadProject' | 'readBlob'>, projectId: string, viewport: ModelViewport | null): ProjectModel {
  const [state, setState] = useState<ProjectModelState>({ project: null, error: null, textures: null });
  const [reloads, setReloads] = useState(0);
  const waiting = useRef<((problem: string | null) => void)[]>([]); // reload callers waiting for the next shown (or failed) model
  const reload = useCallback(
    () =>
      new Promise<string | null>((resolve) => {
        waiting.current.push(resolve);
        setReloads((count) => count + 1);
      }),
    [],
  );
  useEffect(
    () => () => {
      for (const resolve of waiting.current.splice(0)) resolve('The project was closed.');
    },
    [],
  );

  useEffect(() => {
    if (viewport === null) return;
    let cancelled = false;
    const settle = (next: ProjectModelState): void => {
      setState(next);
      for (const resolve of waiting.current.splice(0)) resolve(next.error);
    };
    const show = async (): Promise<void> => {
      const loaded = await store.loadProject(projectId);
      if (cancelled) return;
      if (!loaded.ok) return settle({ project: null, error: loaded.error.message, textures: null });
      const project = loaded.value;
      const blob = await store.readBlob(projectId, project.modelBlobKey);
      if (cancelled) return;
      if (blob === null) return settle({ project, error: 'The model file for this project is missing.', textures: null });
      const bytes = await blob.arrayBuffer();
      if (cancelled) return;
      const shown = await viewport.loadModelAsset(bytes);
      if (cancelled) return;
      settle(shown.ok
        ? { project, error: null, textures: [...shown.value.textures, ...listBakedTextures(project, store.readBlob)] }
        : { project, error: shown.error.message, textures: null });
    };
    void show();
    return () => {
      cancelled = true;
    };
  }, [store, projectId, viewport, reloads]);

  return { ...state, reload };
}
