import type { RunError } from '../../generation';
import type { createSession, LoadedModel, ProjectionSession } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';
import { runErrorFromEngine, runErrorFromStore } from '../generateRunErrors';

export interface EnterSetDeps {
  store: Pick<ProjectStore, 'loadSet' | 'readBlob' | 'loadBrushTiles'>;
  engine: { createSession: typeof createSession };
  renderer: Parameters<typeof createSession>[0];
  model: LoadedModel;
  decodeImage: (blob: Blob) => Promise<ImageBitmap>;
  waitForPaint: () => Promise<void>; // viewport-layout R35: the projecting overlay is on screen before the engine blocks the page
}

type EnterOutcome ={ ok: true; value: { set: SavedSetRecord; session: ProjectionSession } } | { ok: false; error: RunError };

const failure = (error: RunError): EnterOutcome => ({ ok: false, error });
const storageFailure = (message: string): EnterOutcome => failure({ category: 'storage-failed', retryable: false, message });

// Mode R31: opens a stored set in the engine: its record, its returned image and its stored brush tiles. Nothing stays open on a failure.
export async function runEnterSet(projectId: string, setId: string, deps: EnterSetDeps): Promise<EnterOutcome> {
  const loaded = await deps.store.loadSet(setId);
  if (!loaded.ok) return failure(runErrorFromStore(loaded.error));
  const set = loaded.value;
  if (set.projectId !== projectId) return storageFailure('That projection set belongs to another project.');

  const blob = await deps.store.readBlob(projectId, set.returnedImage.blobKey);
  if (blob === null) return storageFailure('The image of this projection set is missing.');
  let bitmap: ImageBitmap;
  try {
    bitmap = await deps.decodeImage(blob);
  } catch {
    return storageFailure('The image of this projection set could not be read.');
  }

  const tiles = await deps.store.loadBrushTiles(setId);
  if (!tiles.ok) {
    bitmap.close();
    return failure(runErrorFromStore(tiles.error));
  }
  try {
    await deps.waitForPaint();
    const session = await deps.engine.createSession(deps.renderer, deps.model, set, bitmap, tiles.value);
    if (!session.ok) {
      bitmap.close();
      return failure(runErrorFromEngine(session.error));
    }
    return { ok: true, value: { set, session: session.value } };
  } catch (error) {
    bitmap.close();
    return failure({ category: 'engine', retryable: true, message: 'The projection set could not be opened.', details: error instanceof Error ? error.message : String(error) });
  }
}
