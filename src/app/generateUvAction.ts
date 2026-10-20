import type { GenerateState } from '../generation';
import type { UnwrapOptions } from '../projection/engine';
import type { ProjectRecord } from '../projects/records/projectRecords';
import { runUnwrap, type UnwrapDeps } from './unwrapFlow';

export interface GenerateUvActionDeps extends Omit<UnwrapDeps, 'report'> {
  panel: Pick<GenerateState, 'beginUnwrap' | 'setUnwrapProgress' | 'failUnwrap' | 'clearUnwrap' | 'setSceneState'>;
  showModel: (record: ProjectRecord) => Promise<void>; // the host swaps in the stored record and reloads the viewport
  isActiveProject: () => boolean; // false once the user has opened another project: the panel and viewport then belong to that one
}

// R17: the panel's Generate UV handler. The unwrap saves the model; this only drives the panel's state around it and has the host show the result.
export async function runGenerateUvAction(projectId: string, options: UnwrapOptions, deps: GenerateUvActionDeps): Promise<void> {
  const { panel, showModel, isActiveProject, ...unwrapDeps } = deps;
  panel.beginUnwrap();
  const report = (fraction: number): void => {
    if (isActiveProject()) panel.setUnwrapProgress(fraction);
  };
  const outcome = await runUnwrap(projectId, options, { ...unwrapDeps, report });
  if (!isActiveProject()) return; // the result is stored with its project; nothing of it is shown elsewhere
  if (!outcome.ok) {
    panel.failUnwrap(outcome.error);
    return;
  }
  panel.setSceneState({ hasModel: true, hasUvs: true }); // saved, so true even if the viewport cannot show it
  try {
    await showModel(outcome.value);
  } catch {
    panel.failUnwrap({ category: 'engine', retryable: false, message: 'The UVs were saved, but the model could not be shown. Reopen the project.' });
    return;
  }
  panel.clearUnwrap();
}
