import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProjectStore } from '../projects/ProjectStore';
import type { ProjectRecord } from '../projects/records/projectRecords';
import type { ModelMaterialRecord, ModelTextureRecord, Viewport } from '../viewport';

export type ModelViewport = Pick<Viewport, 'loadModelAsset'>;

interface ProjectModelState {
  project: ProjectRecord | null;
  error: string | null;
  textures: ModelTextureRecord[] | null; // the shown model's own pictures; null until the model is shown
  materials: ModelMaterialRecord[] | null; // the shown model's materials, as the slots count them
  modelKey: number; // changes every time a model is shown: a new model has none of the pictures laid over the old one
}

interface ProjectModel extends ProjectModelState {
  loading: boolean; // the model is being read or shown, from the start and again during a reload
  reload: () => Promise<string | null>; // reads the project and its model again (after a model swap); settles when the model is shown (null) or could not be (the message)
  refreshProject: () => Promise<void>; // re-reads the record and replaces only the store-owned fields (pictures, slots, set ids, normal recipes); the model stays shown
  adoptProject: (project: ProjectRecord) => void; // the shown model was changed in place (mesh edit Apply): takes the new record, reads and shows nothing
}

/**
 * Opens a project in the viewport: reads the record, then its stored model, and shows the model.
 * Waits for the viewport, and does nothing more once the view has been left.
 */
export function useProjectModel(store: Pick<ProjectStore, 'loadProject' | 'readBlob'>, projectId: string, viewport: ModelViewport | null): ProjectModel {
  const [state, setState] = useState<ProjectModelState>({ project: null, error: null, textures: null, materials: null, modelKey: 0 });
  const [loading, setLoading] = useState(true);
  const [reloads, setReloads] = useState(0);
  const shownCount = useRef(0);
  const waiting = useRef<((problem: string | null) => void)[]>([]); // reload callers waiting for the next shown (or failed) model
  const reload = useCallback(
    () =>
      new Promise<string | null>((resolve) => {
        waiting.current.push(resolve);
        setLoading(true);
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

  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const refreshProject = useCallback(async (): Promise<void> => {
    const loaded = await store.loadProject(projectId);
    if (!loaded.ok || !alive.current) return;
    const { pictures, slots, setIds, normalRecipes } = loaded.value; // normal-reauthor R19: the recipes are store-owned too (a generation and a first save add one)
    setState((current) => {
      if (current.project === null) return current;
      const next: ProjectRecord = { ...current.project, pictures, slots, setIds };
      if (normalRecipes === undefined) delete next.normalRecipes;
      else next.normalRecipes = normalRecipes;
      return { ...current, project: next };
    });
  }, [store, projectId]);

  const adoptProject = useCallback((project: ProjectRecord): void => {
    setState((current) => (current.project === null ? current : { ...current, project }));
  }, []);

  useEffect(() => {
    if (viewport === null) return;
    let cancelled = false;
    setLoading(true);
    const settle = (next: Omit<ProjectModelState, 'modelKey'>): void => {
      if (next.error === null) shownCount.current += 1;
      setState({ ...next, modelKey: shownCount.current });
      setLoading(false);
      for (const resolve of waiting.current.splice(0)) resolve(next.error);
    };
    const show = async (): Promise<void> => {
      const loaded = await store.loadProject(projectId);
      if (cancelled) return;
      if (!loaded.ok) return settle({ project: null, error: loaded.error.message, textures: null, materials: null });
      const project = loaded.value;
      const blob = await store.readBlob(projectId, project.modelBlobKey);
      if (cancelled) return;
      if (blob === null) return settle({ project, error: 'The model file for this project is missing.', textures: null, materials: null });
      const bytes = await blob.arrayBuffer();
      if (cancelled) return;
      const shown = await viewport.loadModelAsset(bytes);
      if (cancelled) return;
      settle(shown.ok
        ? { project, error: null, textures: shown.value.textures, materials: shown.value.materials }
        : { project, error: shown.error.message, textures: null, materials: null });
    };
    void show();
    return () => {
      cancelled = true;
    };
  }, [store, projectId, viewport, reloads]);

  return { ...state, loading, reload, refreshProject, adoptProject };
}
