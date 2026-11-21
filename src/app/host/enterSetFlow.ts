import type { RunError } from '../../generation';
import type { createSession, EngineError, LoadedModel, ProjectionSession, SetImages } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';
import { runErrorFromEngine, runErrorFromStore } from '../generateRunErrors';
import { pickUnderlayPicture } from './pickUnderlayPicture';

export interface EnterSetDeps {
  store: Pick<ProjectStore, 'loadSet' | 'readBlob' | 'loadBrushTiles' | 'loadProject'>;
  materials?: readonly { index: number }[]; // the shown model's materials: a mask set shows the albedo that is in force on all of them (mask-mode R9)
  engine: { createSession: typeof createSession };
  renderer: Parameters<typeof createSession>[0];
  model: LoadedModel;
  decodeImage: (blob: Blob) => Promise<ImageBitmap>;
  waitForPaint: () => Promise<void>; // viewport-layout R35: the projecting overlay is on screen before the engine blocks the page
}

type EnterOutcome ={ ok: true; value: { set: SavedSetRecord; session: ProjectionSession } } | { ok: false; error: RunError };

const failure = (error: RunError): EnterOutcome => ({ ok: false, error });
const storageFailure = (message: string): EnterOutcome => failure({ category: 'storage-failed', retryable: false, message });
const unreadable = (message: string): { ok: false; error: EngineError } => ({ ok: false, error: { code: 'image-unreadable', message } });

// Custom R21: the stored images of a set, opened one at a time when the engine asks; a missing or undecodable file is a failed open.
function stockSetImages(projectId: string, set: SavedSetRecord, deps: EnterSetDeps): SetImages {
  return {
    sizes: set.images.map((image) => ({ width: image.width, height: image.height })),
    async open(index) {
      const blob = await deps.store.readBlob(projectId, set.images[index]!.blobKey);
      if (blob === null) return unreadable('The image of this projection set is missing.');
      try {
        return { ok: true, value: await deps.decodeImage(blob) };
      } catch {
        return unreadable('The image of this projection set could not be read.');
      }
    },
  };
}

// mask-mode R9: the albedo picture shown under a mask set, or undefined when there is no single albedo or its file cannot be read (the set still opens).
async function readUnderlay(projectId: string, deps: EnterSetDeps): Promise<ImageBitmap | undefined> {
  const project = await deps.store.loadProject(projectId);
  if (!project.ok) return undefined;
  const picture = pickUnderlayPicture(project.value, deps.materials ?? []);
  if (picture === null) return undefined;
  try {
    const blob = await deps.store.readBlob(projectId, picture.blobKey);
    return blob === null ? undefined : await deps.decodeImage(blob);
  } catch {
    return undefined;
  }
}

// Mode R31: opens a stored set in the engine: its record, its stored brush tiles and its images (read by the engine as it needs them).
export async function runEnterSet(projectId: string, setId: string, deps: EnterSetDeps): Promise<EnterOutcome> {
  const loaded = await deps.store.loadSet(setId);
  if (!loaded.ok) return failure(runErrorFromStore(loaded.error));
  const set = loaded.value;
  if (set.projectId !== projectId) return storageFailure('That projection set belongs to another project.');

  const tiles = await deps.store.loadBrushTiles(setId);
  if (!tiles.ok) return failure(runErrorFromStore(tiles.error));
  const underlay = set.kind === 'mask' ? await readUnderlay(projectId, deps) : undefined;
  try {
    await deps.waitForPaint();
    const images = stockSetImages(projectId, set, deps);
    const session = set.kind === 'mask'
      ? await deps.engine.createSession(deps.renderer, deps.model, { ...set, palette: set.maskPlan?.palette ?? [] }, images, tiles.value, {}, underlay ? { underlay } : undefined)
      : await deps.engine.createSession(deps.renderer, deps.model, set, images, tiles.value);
    if (!session.ok) {
      underlay?.close();
      return failure(runErrorFromEngine(session.error));
    }
    return { ok: true, value: { set, session: session.value } }; // a session that was given the underlay owns it now
  } catch (error) {
    underlay?.close();
    return failure({ category: 'engine', retryable: true, message: 'The projection set could not be opened.', details: error instanceof Error ? error.message : String(error) });
  }
}
