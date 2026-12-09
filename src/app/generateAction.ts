import type { StoreApi } from 'zustand';
import { describeGenerateAvailability, findCatalogModel, type GenerateState, type RunLogActions } from '../generation';
import type { ProjectionSession } from '../projection/engine';
import type { SavedSetRecord } from '../projects/records/savedSetRecord';
import { buildGenerateInputs, type ImageSizeCaps } from './buildGenerateInputs';
import { collectRunPreviews, IMAGE_PREVIEW_SIDE } from './generate/collectRunPreviews';
import { openGeneratedSet } from './generate/openGeneratedSet';
import { trackGenerationRun } from './generate/trackGenerationRun';
import type { GenerateCheckpoint, GenerateDeps, runGenerate } from './generateFlow';

// What Retry needs: the failed run's checkpoint and the run log row that run wrote (generate R25).
export interface RetryState {
  checkpoint: GenerateCheckpoint;
  logId: string;
}

export interface GenerateActionDeps {
  panel: StoreApi<GenerateState>;
  run: typeof runGenerate;
  runDeps: Omit<GenerateDeps, 'signal' | 'report' | 'onEnhancedPrompt' | 'onEnhancerSnapshot' | 'onAtlasCaptured' | 'onImageReturned'>;
  signal: AbortSignal;
  enterGenerated: (set: SavedSetRecord, session: ProjectionSession) => boolean; // false: the host refused and disposed the session
  isCurrentRun: () => boolean; // false once the project was left (a per-visit token, not the project id): nothing more is written to the panel
  log: Pick<RunLogActions, 'begin' | 'resume' | 'setAtlas' | 'setEnhancedPrompt' | 'setImage' | 'finish'>;
  makePreview: (image: Blob, maxSide: number) => Promise<Blob>; // makeImagePreview: the smaller picture a log row keeps
  loadImageSizes: () => Promise<ImageSizeCaps>; // the size caps saved on the Settings Models page (generate R29), read as the run starts
  resume?: RetryState; // Retry: what the failed run produced
}

// R24: the longest side a log row keeps of the atlas.
const ATLAS_PREVIEW_SIDE = 2048;

// Generate R19: what the user is told when required views did not fit in the atlas (engine R50); null when none were dropped.
function describeDroppedViews(droppedAuxIds: string[]): string | null {
  if (droppedAuxIds.length === 0) return null;
  const left = droppedAuxIds.length === 1 ? '1 requested view did not fit in the atlas and was left out.' : `${droppedAuxIds.length} requested views did not fit in the atlas and were left out.`;
  return `${left} Try a larger atlas size.`;
}

// R25: the row a run writes: the one a Retry continues, or a new one (also when that row was deleted or dropped meanwhile).
function openLogRow(projectId: string, state: GenerateState, deps: GenerateActionDeps, startedAt: number): string {
  const { log, resume } = deps;
  if (resume !== undefined && log.resume(resume.logId)) return resume.logId;
  const model = findCatalogModel(state.catalog, state.provider, state.modelId);
  return log.begin({ projectId, modelLabel: model?.displayName ?? state.modelId ?? '', prompt: resume?.checkpoint.used?.prompt ?? state.prompt, startedAt });
}

/**
 * Generate R19: the panel's onGenerate / onRetry. Runs R7 to R12 with the panel's fields, drives the panel around the run and writes the
 * run's log row (R25). Returns what Retry needs after a failure, otherwise null.
 */
export async function runGenerateAction(projectId: string, deps: GenerateActionDeps): Promise<RetryState | null> {
  const { panel, run, runDeps, signal, enterGenerated, isCurrentRun, resume, log, makePreview } = deps;
  const state = panel.getState();
  const availability = describeGenerateAvailability(state);
  if (!availability.enabled || availability.action !== 'generate') return resume ?? null;
  const inputs = buildGenerateInputs(projectId, state, await deps.loadImageSizes(), resume?.checkpoint);
  if (inputs === null || panel.getState().status === 'running') return resume ?? null; // R19: a second click while the sizes were being read starts nothing

  const logId = openLogRow(projectId, state, deps, runDeps.now().getTime());
  const previews = collectRunPreviews(makePreview, {}); // R25: this run's row keeps what arrives after Cancel too
  const failure = await trackGenerationRun({
    panel,
    log,
    logId,
    isCurrentRun,
    previews,
    execute: (report) => run(inputs, {
      ...runDeps,
      signal,
      report,
      onEnhancedPrompt: (text) => log.setEnhancedPrompt(logId, text),
      onEnhancerSnapshot: (snapshot) => {
        if (isCurrentRun()) panel.getState().setEnhancerSnapshot(snapshot); // R41: kept also when the run fails afterwards
      },
      onAtlasCaptured: (atlasPng) => previews.keep(atlasPng, ATLAS_PREVIEW_SIDE, (preview) => log.setAtlas(logId, preview)),
      onImageReturned: (image) => previews.keep(image.blob, IMAGE_PREVIEW_SIDE, (preview) => log.setImage(logId, preview)),
    }),
    onSuccess: (value, isCurrent) => {
      const dropped = describeDroppedViews(value.droppedAuxIds);
      const refused = openGeneratedSet(value, isCurrent, enterGenerated);
      const sentences = [dropped, refused].filter((sentence) => sentence !== null);
      return sentences.length === 0 ? null : sentences.join(' ');
    },
  });
  return failure === null ? null : { checkpoint: failure.checkpoint, logId };
}
