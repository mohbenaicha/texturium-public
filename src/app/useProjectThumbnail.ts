import { useEffect } from 'react';
import type { ProjectStore } from '../projects/ProjectStore';
import type { Viewport } from '../viewport';
import { saveThumbnailFlow } from './saveThumbnailFlow';

interface ProjectThumbnailOptions {
  store: ProjectStore;
  projectId: string;
  viewport: Viewport | null;
  enabled: boolean; // the model is shown and this tab may write the project
  onSaved: () => Promise<void>; // runs after a save that was still wanted (the storage estimate changed)
}

/** Saves the project's thumbnail once its model is shown; a capture that ends after the view closed or lost its lock writes nothing. */
export function useProjectThumbnail({ store, projectId, viewport, enabled, onSaved }: ProjectThumbnailOptions): void {
  useEffect(() => {
    if (viewport === null || !enabled) return;
    let live = true;
    void saveThumbnailFlow(projectId, { viewport, store, shouldSave: () => live }).then(async () => {
      if (live) await onSaved();
    });
    return () => {
      live = false;
    };
  }, [viewport, enabled, projectId, store, onSaved]);
}
