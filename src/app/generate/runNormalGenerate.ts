import { buildNormalPrompt, listCanvases } from '../../generation';
import type { Canvas, CanvasRule, GeneratedImage, ImageGenerator, NormalDetail, PixelPicture, ResolutionKey, Result, RunError, RunStep, UvMesh } from '../../generation';
import type { NormalWork } from '../../generation/normal/runNormalWork';
import type { Provider, ProviderKeySource } from '../../keys';
import { DEFAULT_PARAMS } from '../../normalRecipe/reauthorParams';
import type { validateReturned } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import { logGenerateText } from '../logGenerateText';
import { runErrorFromKey, runErrorFromProvider, runErrorFromStore, runErrorKeyMissing } from '../generateRunErrors';
import { readAlbedoInForce, type AlbedoReaders, type SourceMaterial } from './readAlbedoInForce';
import { validateSquareReturn } from './validateSquareReturn';

export const NORMAL_SAVED_NOT_APPLIED = 'The normal map was saved but could not be applied. Apply it from the Materials tab.';
const NO_SOURCE = 'Bake or apply one albedo to the whole model first.';
const NOT_SQUARE = 'Normal maps need a square albedo picture.';
const NO_SQUARE_CANVAS = 'This image model offers no square image size. Choose another.';
const NO_UV_LAYOUT = 'The model has no UV layout to read the islands from.';
const NOT_BUILT = 'The normal map could not be built.';
export const NORMAL_NOT_SAVED = 'The normal map could not be saved.'; // normal-reauthor R17

export interface NormalRunInputs {
  projectId: string;
  detail: NormalDetail;
  provider: Provider;
  modelId: string;
  resolutionKey: ResolutionKey;
  sizePx: number; // the square side the resolution key stands for
  quality: string | null;
  canvases: CanvasRule | undefined; // the model's shapes per resolution (custom generation R12); the run needs a square one
  materials: SourceMaterial[]; // every material of the model: the source albedo is read from them and the result is applied to them
}

// The pixel side of the run: the shown model's mesh, the off-thread work, and the picture codec (all replaceable in tests).
export interface NormalPixelDeps {
  readMesh: () => UvMesh | null; // the shown model's positions, uvs and triangles; null when it has no UVs
  work: NormalWork;
  decodePicture: (png: Blob, side: number) => Promise<PixelPicture>; // read at `side` x `side`, resized when the picture is another size
  encodePicture: (picture: PixelPicture) => Promise<Blob>; // PNG
}

export interface NormalRunDeps {
  store: Pick<ProjectStore, 'loadProject' | 'readBlob' | 'saveGeneratedPicture' | 'attachNormalRecipe' | 'deletePictures' | 'applyPicture'>;
  keys: Pick<ProviderKeySource, 'ensureUnlocked' | 'resolveKey'>;
  createImageGenerator: (provider: Provider) => ImageGenerator;
  engine: { validateReturned: typeof validateReturned };
  pixels: NormalPixelDeps;
  readModelAlbedo?: AlbedoReaders['readModelAlbedo']; // the model's own albedo of a material, when no picture overrides it (textures R25)
  signal: AbortSignal;
  report: (step: RunStep, fraction: number) => void;
  onSourceRead: (png: Blob) => void; // the upright sheet about to be sent: the run log row keeps a preview of it (R12)
  onImageReturned: (image: GeneratedImage) => void; // the height map the model returned, before it is checked (R12)
  onNormalMade: (png: Blob) => void; // the normal map built from it, before it is stored (R12)
}

export type NormalOutcome = Result<{ pictureId: string; applied: boolean }, RunError>;

const fail = (category: RunError['category'], message: string, retryable = false): NormalOutcome => ({ ok: false, error: { category, retryable, message } });
const cancelled = (): NormalOutcome => fail('aborted', 'Cancelled.');

function pickSquareCanvas(canvases: CanvasRule | undefined, resolutionKey: ResolutionKey): Canvas | null {
  if (canvases === undefined) return null;
  return listCanvases(canvases, resolutionKey).find((canvas) => canvas.width === canvas.height) ?? null;
}

/**
 * normal-map R7-R12, R15-R19: the islands of the albedo picture in force are turned upright on one sheet, one provider call turns the sheet into a height map,
 * the app derives the normals from it and puts them back in the albedo's layout, and the result is stored as a generated picture and applied to every material.
 * Nothing is stored unless the answer was checked; a result that arrives after Cancel is dropped. Retry runs this again from the start.
 */
export async function runNormalGenerate(inputs: NormalRunInputs, deps: NormalRunDeps): Promise<NormalOutcome> {
  if (deps.signal.aborted) return cancelled();
  deps.report('prepare', 0);

  const loaded = await deps.store.loadProject(inputs.projectId);
  if (!loaded.ok) return { ok: false, error: runErrorFromStore(loaded.error) };
  const read = await readAlbedoInForce(loaded.value, inputs.materials, { readPictureBlob: (blobKey) => deps.store.readBlob(inputs.projectId, blobKey), ...(deps.readModelAlbedo === undefined ? {} : { readModelAlbedo: deps.readModelAlbedo }) });
  if (!read.ok) return read.reason === 'none' ? fail('validation', NO_SOURCE) : fail('storage-failed', 'The albedo picture could not be read.');
  const source = read.value;
  if (source.width !== source.height) return fail('validation', NOT_SQUARE);
  const canvas = pickSquareCanvas(inputs.canvases, inputs.resolutionKey);
  if (canvas === null) return fail('validation', NO_SQUARE_CANVAS);
  const mesh = deps.pixels.readMesh();
  if (mesh === null) return fail('validation', NO_UV_LAYOUT);

  const albedoPng = source.blob;
  if (deps.signal.aborted) return cancelled();

  // R15-R17: the upright sheet. Refusals (no baked area, no fit) come back before any provider call.
  let sheetPng: Blob;
  let sheet;
  try {
    const albedo = await deps.pixels.decodePicture(albedoPng, source.width);
    if (deps.signal.aborted) return cancelled();
    const built = await deps.pixels.work.prepare(albedo, mesh, deps.signal);
    if (deps.signal.aborted) return cancelled();
    if (!built.ok) return { ok: false, error: built.error };
    sheet = built.value;
    sheetPng = await deps.pixels.encodePicture(sheet.picture);
  } catch {
    return deps.signal.aborted ? cancelled() : fail('engine', NOT_BUILT);
  }
  if (deps.signal.aborted) return cancelled();
  deps.onSourceRead(sheetPng);

  const unlocked = await deps.keys.ensureUnlocked();
  if (!unlocked.ok) return { ok: false, error: runErrorFromKey(unlocked.error) };
  const resolved = await deps.keys.resolveKey(inputs.provider, deps.signal);
  if (!resolved.ok) return { ok: false, error: resolved.error.code === 'vault-missing' ? runErrorKeyMissing(inputs.provider) : runErrorFromKey(resolved.error) };

  if (deps.signal.aborted) return cancelled(); // a Cancel during the unlock or the key read stops the run before any provider call
  deps.report('generate', 0);
  const prompt = buildNormalPrompt(inputs.detail);
  logGenerateText('[generate] normal map (height) prompt', prompt);
  const answer = await deps.createImageGenerator(inputs.provider).generate(
    { model: inputs.modelId, prompt, images: [sheetPng], references: [], resolutionKey: inputs.resolutionKey, sizePx: inputs.sizePx, canvas, quality: inputs.quality },
    { apiKey: resolved.value, signal: deps.signal },
  );
  if (deps.signal.aborted) return cancelled(); // a late answer is dropped
  if (!answer.ok) return { ok: false, error: runErrorFromProvider(answer.error) };
  deps.onImageReturned(answer.value);

  const checked = await validateSquareReturn(answer.value.blob, deps.engine.validateReturned);
  if (deps.signal.aborted) return cancelled();
  if (!checked.ok) return checked;

  // R18-R19: the height map to normals on the sheet, then back to the albedo's layout.
  deps.report('derive', 0);
  // normal-reauthor R17: the normals are the base, kept as they are; the picture stored is the base re-authored at the default params (seams already flat).
  let basePng: Blob;
  let normalPng: Blob;
  try {
    const height = await deps.pixels.decodePicture(answer.value.blob, sheet.picture.side);
    if (deps.signal.aborted) return cancelled();
    const normals = await deps.pixels.work.finish(height, sheet, deps.signal);
    if (deps.signal.aborted) return cancelled();
    basePng = await deps.pixels.encodePicture(normals);
    const reauthored = await deps.pixels.work.reauthor(normals, mesh, DEFAULT_PARAMS, deps.signal);
    if (deps.signal.aborted) return cancelled();
    normalPng = await deps.pixels.encodePicture(reauthored);
  } catch {
    return deps.signal.aborted ? cancelled() : fail('engine', NOT_BUILT);
  }
  if (deps.signal.aborted) return cancelled();
  deps.onNormalMade(normalPng);

  const saved = await deps.store.saveGeneratedPicture(inputs.projectId, normalPng, {
    channel: 'normal',
    width: sheet.picture.side,
    height: sheet.picture.side,
    origin: { kind: 'generate', channel: 'normal', sourcePictureId: source.id, detail: inputs.detail, modelId: inputs.modelId },
  });
  if (!saved.ok) return { ok: false, error: runErrorFromStore(saved.error) };
  const recipe = await deps.store.attachNormalRecipe(inputs.projectId, { pictureId: saved.value.id, base: basePng, params: DEFAULT_PARAMS });
  if (!recipe.ok) {
    await deps.store.deletePictures(inputs.projectId, [saved.value.id]); // the run fails as a whole and stores no picture; a picture left behind would only be adopted later (R16)
    return fail('storage-failed', NORMAL_NOT_SAVED);
  }
  const applied = await deps.store.applyPicture(inputs.projectId, saved.value.id, inputs.materials);
  return { ok: true, value: { pictureId: saved.value.id, applied: applied.ok } };
}
