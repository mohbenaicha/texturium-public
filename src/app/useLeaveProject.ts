import { useEffect, useRef, useState } from 'react';
import type { Viewport } from '../viewport';
import type { ProjectStore } from '../projects/ProjectStore';
import { openProjectList } from './openProjectList';
import { forgetOpenProject } from './openProjectMemory';
import { openSettings } from './openSettings';
import { allowNextMove } from './routeGuard';
import { listHash, settingsHash } from './router';
import { saveThumbnailFlow } from './saveThumbnailFlow';

interface LeaveProjectOptions {
  store: ProjectStore;
  projectId: string;
  viewport: Viewport | null;
  canSaveThumbnail: boolean; // the model is shown and this tab holds the project's lock
  isSetOpen: boolean;
  leaveSet(): Promise<boolean>;
}

interface LeaveProject {
  leavingForList: boolean; // the open set is being saved: the mode takes no edits meanwhile
  showProjectList(): Promise<void>;
  showSettings(): Promise<void>;
}

/** Leaving the open project for the project list or the Settings view: the open set is left first, and a view that is gone by then is not navigated. */
export function useLeaveProject({ store, projectId, viewport, canSaveThumbnail, isSetOpen, leaveSet }: LeaveProjectOptions): LeaveProject {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const [leavingForList, setLeavingForList] = useState(false);
  const whileLeaving = async (leave: () => Promise<void>): Promise<void> => {
    setLeavingForList(true);
    try {
      await leave();
    } finally {
      if (mounted.current) setLeavingForList(false);
    }
  };

  const showProjectList = (): Promise<void> =>
    whileLeaving(() =>
      openProjectList({
        isSetOpen,
        leaveSet,
        close: {
          saveThumbnail: async () => {
            if (viewport !== null && canSaveThumbnail) await saveThumbnailFlow(projectId, { viewport, store });
          },
          forgetOpenProject: () => forgetOpenProject(store),
          showList: () => {
            allowNextMove();
            window.location.hash = listHash();
          },
          isStillOpen: () => mounted.current,
        },
      }),
    );

  const showSettings = (): Promise<void> =>
    whileLeaving(() =>
      openSettings({
        isSetOpen,
        leaveSet,
        isStillOpen: () => mounted.current,
        show: () => {
          allowNextMove();
          window.location.hash = settingsHash('api-keys');
        },
      }),
    );

  return { leavingForList, showProjectList, showSettings };
}
