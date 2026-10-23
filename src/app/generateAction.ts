import type { StoreApi } from 'zustand';
import { describeGenerateAvailability, type GenerateState } from '../generation';
import type { ProjectionSession } from '../projection/engine';
import type { SavedSetRecord } from '../projects/records/savedSetRecord';
import { buildGenerateInputs } from './buildGenerateInputs';
import type { GenerateCheckpoint, GenerateDeps, runGenerate } from './generateFlow';

export interface GenerateActionDeps {
  panel: StoreApi<GenerateState>;
  run: typeof runGenerate;
  runDeps: Omit<GenerateDeps, 'signal' | 'report' | 'onEnhancedPrompt' | 'onAtlasCaptured'>;
  signal: AbortSignal;
  enterGenerated: (set: SavedSetRecord, session: ProjectionSession) => boolean; // false: the host refused and disposed the session
  isCurrentRun: () => boolean; // false once the project was left (a per-visit token, not the project id): nothing more is written to the panel
  resume?: GenerateCheckpoint; // Retry: what the failed run produced
}

const SAVED_NOT_OPENED = 'The set is saved. Open it from the Projections tab.';

// Generate R19: what the user is told when required views did not fit in the atlas (engine R50); null when none were dropped.
function describeDroppedViews(droppedAuxIds: string[]): string | null {
  if (droppedAuxIds.length === 0) return null;
  const left = droppedAuxIds.length === 1 ? '1 requested view did not fit in the atlas and was left out.' : `${droppedAuxIds.length} requested views did not fit in the atlas and were left out.`;
  return `${left} Try a larger atlas size.`;
}

/**
 * Generate R19: the panel's onGenerate / onRetry. Runs R7 to R12 with the panel's fields and drives the panel around the run.
 * Returns the checkpoint to keep for Retry after a failure, otherwise null.
 */
export async function runGenerateAction(projectId: string, deps: GenerateActionDeps): Promise<GenerateCheckpoint | null> {
  const { panel, run, runDeps, signal, enterGenerated, isCurrentRun, resume } = deps;
  const state = panel.getState();
  const availability = describeGenerateAvailability(state);
  if (!availability.enabled || availability.action !== 'generate') return resume ?? null;
  const inputs = buildGenerateInputs(projectId, state, resume);
  if (inputs === null) return resume ?? null;

  state.beginRun();
  const outcome = await run(inputs, {
    ...runDeps,
    signal,
    report: (step, fraction) => {
      if (isCurrentRun()) panel.getState().setStep(step, fraction);
    },
    onEnhancedPrompt: (text) => {
      if (isCurrentRun()) panel.getState().setEnhancedPrompt(text);
    },
    onAtlasCaptured: (atlasPng) => {
      if (isCurrentRun()) panel.getState().setAtlasPreview(atlasPng);
    },
  });

  if (!isCurrentRun()) {
    if (outcome.ok) outcome.value.session.dispose(); // the set stays saved; nobody is left to show it
    return null;
  }
  const after = panel.getState();
  if (outcome.ok) {
    after.clearRun();
    const sentences = [describeDroppedViews(outcome.value.droppedAuxIds)];
    if (!enterGenerated(outcome.value.set, outcome.value.session)) sentences.push(SAVED_NOT_OPENED);
    const notice = sentences.filter((sentence) => sentence !== null).join(' ');
    if (notice !== '') after.setNotice(notice);
    return null;
  }
  if (outcome.error.category === 'aborted') {
    after.clearRun();
    return null;
  }
  after.failRun(outcome.error);
  return outcome.checkpoint;
}
