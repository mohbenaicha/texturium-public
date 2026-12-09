import type { RunError } from '../generation';
import type { exportModelGlb, ensureUvs, LoadedModel, loadModel, UnwrapOptions } from '../projection/engine';
import type { ProjectStore } from '../projects/ProjectStore';
import { unwrappedModelBlobKey } from '../projects/records/blobKeys';
import type { ProjectRecord } from '../projects/records/projectRecords';
import { runErrorFromEngine, runErrorFromStore } from './generateRunErrors';

export interface UnwrapDeps {
  store: Pick<ProjectStore, 'loadProject' | 'readBlob' | 'writeBlob' | 'replaceProjectModel'>;
  engine: { loadModel: typeof loadModel; ensureUvs: typeof ensureUvs; exportModelGlb: typeof exportModelGlb };
  newId: () => string;
  report: (fraction: number) => void; // 0-1 over the whole run
}

type UnwrapOutcome ={ ok: true; value: ProjectRecord } | { ok: false; error: RunError };

const UNWRAP_SHARE = 0.9; // the unwrap is nearly all of the time; the rest is loading, exporting and saving
const MODEL_MIME = 'model/gltf-binary';
const failure = (error: RunError): UnwrapOutcome => ({ ok: false, error });

// R17: unwraps the stored model of a project that has no UVs and stores the result as its model. The store replaces the model last, so a failure
// at any earlier step leaves the project as it was (at most one unreferenced file remains after a failed replace).
export async function runUnwrap(projectId: string, options: UnwrapOptions, deps: UnwrapDeps): Promise<UnwrapOutcome> {
  deps.report(0);
  const loadedProject = await deps.store.loadProject(projectId);
  if (!loadedProject.ok) return failure(runErrorFromStore(loadedProject.error));
  const project = loadedProject.value;
  if (project.mesh.uvSource !== 'none') return failure({ category: 'engine', retryable: false, message: 'This model already has UVs.' });
  const stored = await deps.store.readBlob(projectId, project.modelBlobKey);
  if (stored === null) return failure({ category: 'storage-failed', retryable: false, message: 'The model file for this project is missing.' });

  const geometries: LoadedModel['geometry'][] = [];
  try {
    const bytes = await stored.arrayBuffer().catch(() => null);
    if (bytes === null) return failure({ category: 'storage-failed', retryable: false, message: 'The model file for this project could not be read.' });
    const model = await deps.engine.loadModel(bytes, { includeHidden: true }); // mesh edit R32: hidden parts are unwrapped too, and the result carries no hidden marks
    if (!model.ok) return failure(runErrorFromEngine(model.error));
    geometries.push(model.value.geometry);
    const unwrapped = await deps.engine.ensureUvs(model.value, options, { onProgress: (update) => deps.report(update.fraction * UNWRAP_SHARE) });
    if (!unwrapped.ok) return failure(runErrorFromEngine(unwrapped.error));
    geometries.push(unwrapped.value.geometry);
    const glb = await deps.engine.exportModelGlb(unwrapped.value);
    if (!glb.ok) return failure(runErrorFromEngine(glb.error));

    const modelBlobKey = unwrappedModelBlobKey(deps.newId());
    const written = await deps.store.writeBlob(projectId, modelBlobKey, new Blob([glb.value], { type: MODEL_MIME }));
    if (!written.ok) return failure(runErrorFromStore(written.error));
    const replaced = await deps.store.replaceProjectModel(projectId, { modelBlobKey, mesh: unwrapped.value.meshRecord, textureSizePx: options.resolution }); // projects R18
    if (!replaced.ok) return failure(runErrorFromStore(replaced.error));
    deps.report(1);
    // The record as the store now holds it, so an edit saved during the unwrap is kept. If it cannot be read back, the one computed here: the
    // slots were made for the old UVs and are cleared, the pictures stay (textures R19).
    const committed = await deps.store.loadProject(projectId);
    if (committed.ok) return { ok: true, value: committed.value };
    return { ok: true, value: { ...project, mesh: unwrapped.value.meshRecord, modelBlobKey, slots: [], textureSizePx: options.resolution } };
  } catch (error) {
    return failure({ category: 'engine', retryable: false, message: 'UV generation failed unexpectedly.', details: error instanceof Error ? error.message : String(error) });
  } finally {
    for (const geometry of geometries) geometry.dispose();
  }
}
