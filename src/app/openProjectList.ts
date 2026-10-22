import { closeProject, type CloseProjectSteps } from './closeProject';

export interface OpenProjectListSteps {
  isSetOpen: boolean;
  leaveSet(): Promise<boolean>; // Exit: saves, then true once left; false when the save failed
  close: CloseProjectSteps;
}

/**
 * "Open project": an open set is left through Exit first. If its save fails the person stays on the project (the host shows the message with Retry),
 * so nothing of the close runs.
 */
export async function openProjectList(steps: OpenProjectListSteps): Promise<void> {
  if (steps.isSetOpen && !(await steps.leaveSet())) return;
  if (!steps.close.isStillOpen()) return; // the view was left during the save: its viewport is gone
  await closeProject(steps.close);
}
