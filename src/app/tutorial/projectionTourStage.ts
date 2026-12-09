import { createRouteTourStage, type RouteTourStageDeps, type TourStage } from '../../tutorial';
import { listHash, projectHash, SETTINGS_SECTIONS, settingsHash, type SettingsSection } from '../router';

/** Longer than materialgen's: a projection set and the masks take a while to come up (app/tutorial R6). */
export const REVEAL_BUDGET_MS = 20_000;

export interface ProjectionTourStageDeps extends Omit<RouteTourStageDeps, 'hashFor' | 'listHash' | 'onReturnedToList' | 'revealTimeoutMs'> {
  findDemoId: () => Promise<string | null>; // the project every project step runs in (app/tutorial R2)
  forgetOpenProject: () => Promise<unknown>;
  revealTimeoutMs?: number;
}

/** The projection app's stage: hash routes for the demo project, the project list and Settings. */
export function createProjectionTourStage({ findDemoId, forgetOpenProject, revealTimeoutMs = REVEAL_BUDGET_MS, ...deps }: ProjectionTourStageDeps): TourStage {
  const hashFor = async (stage: string = 'project'): Promise<string | null> => {
    if (stage === 'list') return listHash();
    if (stage.startsWith('settings:')) {
      const section = stage.slice('settings:'.length);
      return SETTINGS_SECTIONS.includes(section as SettingsSection) ? settingsHash(section as SettingsSection) : null;
    }
    const id = await findDemoId();
    return id === null ? null : projectHash(id);
  };
  return createRouteTourStage({ ...deps, revealTimeoutMs, hashFor, listHash, onReturnedToList: forgetOpenProject });
}
