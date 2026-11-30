import { buildSheetImagePrompt, describeSheetCaption, recipeForChannel } from '../../generation';
import type { AtlasRender, PlanCameraName, RecipeChannel, RunError, RunStep, TilePlacement } from '../../generation';
import { isMarkableView } from '../../projection/engine';
import { logGenerateText } from '../logGenerateText';
import { runErrorCancelled, runErrorFromProvider, runErrorFromRejectedImage } from '../generateRunErrors';
import type { CustomGenerateDeps, SheetJob, SheetProgress, ValidatedImage } from './customTypes';
import { resolveRunKey } from './resolveRunKey';

export type SheetCallDeps = Pick<CustomGenerateDeps, 'models' | 'createImageGenerator' | 'signal' | 'onSheetReturned'> & {
  keys: Pick<CustomGenerateDeps['keys'], 'resolveKey'>;
  engine: Pick<CustomGenerateDeps['engine'], 'validateReturned'>;
};

// What a sheet's call needs besides the sheet itself.
export interface SheetCallContext {
  description: string; // the enhancer's text, the same for every sheet (R15)
  channel: RecipeChannel;
  atlasRender: AtlasRender;
  references: Blob[]; // the lead: the user's references as sent; a follow-up: the lead's returned image only (R13)
  leadCameras: number[] | null; // set on a follow-up sheet: the cameras the lead image shows (R14)
  prompt?: string; // mask-generation R21: the sheet's whole prompt, sent as it is in place of the recipe, description and tile text
  names: readonly PlanCameraName[]; // the plan's cameras, as `job.cameras` indexes them (custom-cameras R21)
}

export type SheetOutcome = { ok: true; value: ValidatedImage } | { ok: false; error: RunError; step: Extract<RunStep, 'generate' | 'validate'> };

const cancelled = (): SheetOutcome => ({ ok: false, step: 'generate', error: runErrorCancelled() });

function placeTiles(job: SheetJob): TilePlacement[] {
  if (job.kind === 'aux') return [];
  return job.fit.tiles.map((tile) => ({ camera: job.cameras[tile.index]!, centerX: tile.cropRect.x + tile.cropRect.w / 2, centerY: tile.cropRect.y + tile.cropRect.h / 2 }));
}

// R17: a failure that says which image it is: "Image 3 (Left, Right): ...".
function nameSheet(job: SheetJob, names: readonly PlanCameraName[], error: RunError): RunError {
  if (error.category === 'aborted') return error;
  return { ...error, message: `Image ${job.index + 1} (${describeSheetCaption(job.cameras, job.kind, names)}): ${error.message}` };
}

// R12-R14, R17-R19: asks the sheet's model for the sheet's image and checks the answer against the sheet's canvas. What was already done is
// kept in `progress` (a validated image; an answer that was not yet checked) and not asked again; only a failed check drops the answer. A result
// that arrives after Cancel is dropped: it is neither kept nor reported.
export async function generateOneSheet(job: SheetJob, progress: SheetProgress, context: SheetCallContext, deps: SheetCallDeps): Promise<SheetOutcome> {
  if (progress.image !== undefined) return { ok: true, value: progress.image };
  const fail = (step: 'generate' | 'validate', error: RunError): SheetOutcome => ({ ok: false, step, error: nameSheet(job, context.names, error) });
  if (deps.signal.aborted) return cancelled();

  if (progress.returned === undefined) {
    const { settings } = job;
    const resolved = await resolveRunKey(deps.keys, settings.provider, deps.signal);
    if (!resolved.ok) return fail('generate', resolved.error.category === 'auth' ? { ...resolved.error, retryable: true } : resolved.error); // R19: the vault locked mid-run; Retry asks to unlock again
    const apiKey = resolved.value;
    const prompt = context.prompt ?? buildSheetImagePrompt({
      recipe: recipeForChannel(context.channel, context.atlasRender),
      description: context.description,
      referenceCount: context.references.length,
      leadCameras: context.leadCameras,
      aux: job.kind === 'aux',
      tiles: placeTiles(job),
      viewsMarked: progress.captured!.cameras.some(isMarkableView), // bas-relief R10, custom-cameras R23
      names: context.names,
    });
    logGenerateText(`[generate] image prompt (image ${job.index + 1})`, prompt); // R35
    const answer = await deps.createImageGenerator(settings.provider).generate(
      { model: settings.modelId, prompt, images: [progress.captured!.png], references: context.references, resolutionKey: settings.resolutionKey, sizePx: deps.models.sizeOf(settings), canvas: job.fit.canvas, quality: settings.quality },
      { apiKey, signal: deps.signal },
    );
    if (deps.signal.aborted) return cancelled();
    if (!answer.ok) return fail('generate', runErrorFromProvider(answer.error));
    progress.returned = answer.value;
  }

  const returned = progress.returned;
  deps.onSheetReturned(job.index, returned);
  const checked = await deps.engine.validateReturned(returned.blob, { aspect: job.expectedAspect });
  if (deps.signal.aborted) return cancelled();
  if (!checked.ok) {
    delete progress.returned;
    return fail('validate', runErrorFromRejectedImage(checked.error));
  }
  const { sha256, width, height, mime } = checked.value;
  progress.image = { blob: returned.blob, mimeType: returned.mimeType, record: { sha256, width, height, mime } };
  return { ok: true, value: progress.image };
}
