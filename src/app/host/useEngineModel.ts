import { useCallback, useEffect, useRef, useState } from 'react';
import type { LoadedModel, Result } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { ProjectRecord } from '../../projects/records/projectRecords';

export interface EngineModelOptions {
  store: Pick<ProjectStore, 'readBlob'>;
  project: ProjectRecord | null;
  loadModel: (glb: ArrayBuffer) => Promise<Result<LoadedModel>>;
}

export interface EngineModel {
  model: LoadedModel | null; // null while loading, or when the stored model cannot be read (the viewport shows that error)
  swap: (next: LoadedModel) => void; // Generate UV hands over the model it exported; the old one is freed
}

/**
 * The project's model as the engine reads it, for createSession and runGenerate (mode R31). The viewport keeps its own copy for drawing.
 * Freed when the project is left (mode R34).
 */
export function useEngineModel({ store, project, loadModel }: EngineModelOptions): EngineModel {
  const [model, setModel] = useState<LoadedModel | null>(null);
  const current = useRef<LoadedModel | null>(null);
  const projectId = project?.id ?? null;
  const modelBlobKey = project?.modelBlobKey ?? null;

  useEffect(() => {
    if (projectId === null || modelBlobKey === null) return undefined;
    let cancelled = false;
    const load = async (): Promise<void> => {
      const blob = await store.readBlob(projectId, modelBlobKey);
      if (cancelled || blob === null) return;
      const loaded = await loadModel(await blob.arrayBuffer());
      if (!loaded.ok) return;
      if (cancelled) {
        loaded.value.geometry.dispose();
        return;
      }
      current.current = loaded.value;
      setModel(loaded.value);
    };
    void load();
    return () => {
      cancelled = true;
      current.current?.geometry.dispose();
      current.current = null;
      setModel(null);
    };
  }, [store, projectId, modelBlobKey, loadModel]);

  const swap = useCallback((next: LoadedModel) => {
    if (current.current !== null && current.current !== next) current.current.geometry.dispose();
    current.current = next;
    setModel(next);
  }, []);

  return { model, swap };
}
