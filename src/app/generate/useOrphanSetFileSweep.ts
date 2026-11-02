import { useEffect, useRef } from 'react';
import type { ProjectStore } from '../../projects/ProjectStore';

/**
 * Custom R20: deletes the files of set folders that no record backs (a crash between the image files and the record leaves one) once, when a
 * project that can be written is shown. A failed sweep is ignored: it only leaves wasted space, and nothing blocks opening.
 */
export function useOrphanSetFileSweep({ store, projectId, enabled }: { store: Pick<ProjectStore, 'sweepOrphanSetFiles'>; projectId: string; enabled: boolean }): void {
  const swept = useRef<string | null>(null);
  useEffect(() => {
    if (!enabled || swept.current === projectId) return;
    swept.current = projectId;
    void Promise.resolve(store.sweepOrphanSetFiles(projectId)).catch(() => undefined);
  }, [store, projectId, enabled]);
}
