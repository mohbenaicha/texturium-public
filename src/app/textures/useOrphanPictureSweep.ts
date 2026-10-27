import { useEffect, useRef } from 'react';
import type { ProjectStore } from '../../projects/ProjectStore';

/**
 * Textures R17: deletes the picture files no record lists (a crash can leave one) once, when a project that can be written is shown.
 * A failed sweep is ignored: it only leaves wasted space, and nothing blocks opening.
 */
export function useOrphanPictureSweep({ store, projectId, enabled }: { store: Pick<ProjectStore, 'sweepOrphanPictures'>; projectId: string; enabled: boolean }): void {
  const swept = useRef<string | null>(null);
  useEffect(() => {
    if (!enabled || swept.current === projectId) return;
    swept.current = projectId;
    void store.sweepOrphanPictures(projectId).catch(() => undefined);
  }, [store, projectId, enabled]);
}
