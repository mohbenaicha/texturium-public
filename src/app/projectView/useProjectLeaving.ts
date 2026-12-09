import { generateStore } from '../../generation';
import type { ProjectStore } from '../../projects/ProjectStore';
import { useRouteGuard } from '../../shell';
import type { Viewport } from '../../viewport';
import type { ProjectionHost } from '../host/useProjectionHost';
import { useLeaveProject } from '../useLeaveProject';

interface ProjectLeavingOptions {
  store: ProjectStore;
  projectId: string;
  viewport: Viewport | null;
  canSaveThumbnail: boolean; // the model is shown and this tab holds the project's lock
  host: Pick<ProjectionHost, 'open' | 'leave'>;
  taskBlock: string | null; // why a running task refuses an address change
  requestEditorLeave(): Promise<boolean>; // false: the editor keeps its unapplied edits
  flushPendingSaves(): Promise<void>;
}

interface ProjectLeaving {
  leavingForList: boolean;
  showProjectList(): void;
  showSettings(): void;
}

/**
 * Every way out of the open project. The buttons and the route guard (Back, Forward, a typed address; projects R15) share how an open set
 * is left, and differ otherwise: the buttons save first and do not ask about a running task or the mesh edit.
 */
export function useProjectLeaving({ store, projectId, viewport, canSaveThumbnail, host, taskBlock, requestEditorLeave, flushPendingSaves }: ProjectLeavingOptions): ProjectLeaving {
  const leaveSetThenFlush = async (): Promise<boolean> => {
    const left = await host.leave('exit');
    if (left) await flushPendingSaves();
    return left;
  };
  const leave = useLeaveProject({ store, projectId, viewport, canSaveThumbnail, isSetOpen: host.open !== null, leaveSet: leaveSetThenFlush });
  useRouteGuard(async () => {
    if (taskBlock !== null) {
      generateStore.getState().setNotice(taskBlock);
      return false;
    }
    if (!(await requestEditorLeave())) return false; // mesh edit R4: unapplied edits ask Apply, Discard or Stay
    if (host.open !== null) return leaveSetThenFlush();
    await flushPendingSaves();
    return true;
  });
  const afterFlush = (action: () => Promise<void>) => (): void => void flushPendingSaves().then(action);
  return {
    leavingForList: leave.leavingForList,
    showProjectList: afterFlush(() => leave.showProjectList()),
    showSettings: afterFlush(() => leave.showSettings()),
  };
}
