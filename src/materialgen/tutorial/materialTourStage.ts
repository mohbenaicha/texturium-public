import { createRouteTourStage, type RouteTourStageDeps, type TourStage } from '@shared/tutorial';
import { listHash, projectHash, settingsHash, SETTINGS_SECTIONS, type SettingsSection } from '../app/routes/router';

export interface MaterialTourStageDeps extends Omit<RouteTourStageDeps, 'hashFor' | 'listHash' | 'onReturnedToList'> {
  findSampleId: () => Promise<string | null>; // the bundled sample every project step runs in (tutorial R4)
  forgetOpenProject: () => Promise<unknown>; // the tour must not leave its sample as the project to reopen at the next start
}

/** The material app's stage for the tour (tutorial R4): hash routes for the sample project, the project list and Settings. */
export function createMaterialTourStage({ findSampleId, forgetOpenProject, ...deps }: MaterialTourStageDeps): TourStage {
  const hashFor = async (stage: string = 'project'): Promise<string | null> => {
    if (stage === 'list') return listHash();
    if (stage.startsWith('settings:')) {
      const section = stage.slice('settings:'.length);
      return SETTINGS_SECTIONS.includes(section as SettingsSection) ? settingsHash(section as SettingsSection) : null;
    }
    const id = await findSampleId();
    return id === null ? null : projectHash(id);
  };
  return createRouteTourStage({ ...deps, hashFor, listHash, onReturnedToList: forgetOpenProject });
}
