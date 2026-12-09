import type { loadModel as loadModelGeometry, MeshRecord } from '../projection/engine';
import type { NewProjectInput, ProjectStore } from '../projects/ProjectStore';
import type { GenerateSettingsRecord, ProjectRecord } from '../projects/records/projectRecords';
import type { TextureSize } from '../textureSize/textureSize';
import type { loadModelAsset as loadModelTextures } from '../viewport/loadModelAsset';

type ImportModelErrorCode ='unreadable' | 'invalid-model' | 'store-failed' | 'cancelled';

interface ImportModelError {
  code: ImportModelErrorCode;
  message: string;
}

export type ImportModelResult = { ok: true; value: ProjectRecord } | { ok: false; error: ImportModelError };

export interface ImportModelDeps {
  store: Pick<ProjectStore, 'createProject'>;
  loadModel: typeof loadModelGeometry;
  loadModelAsset: typeof loadModelTextures;
  name?: string; // the name the person typed; without one the project is named after the file
  chooseTextureSize?: () => Promise<TextureSize | null>; // projects R18: asked once the model has been read; null cancels
}

interface ModelFile {
  name: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

const NEW_PROJECT_GENERATE_SETTINGS: GenerateSettingsRecord = {
  prompt: '',
  referenceImages: [],
  channel: 'albedo',
  normalDetail: 2,
  provider: 'gemini',
  modelId: 'gemini-3-pro-image',
  resolutionKey: '2K',
  atlasKey: '2K',
  atlasRender: 'grey',
  tileBorder: true,
  quality: 'medium',
  mode: 'standard',
  customPlan: null,
  customSetups: [],
};

const failure = (code: ImportModelErrorCode, message: string): ImportModelResult => ({ ok: false, error: { code, message } });

function nameFromFileName(fileName: string): string {
  const withoutExtension = fileName.replace(/\.[^.]*$/, '').trim();
  return withoutExtension === '' ? 'Untitled' : withoutExtension;
}

/**
 * Creates a project from a GLB: the geometry and UVs come from the engine, and the viewport loader checks the model can be shown, both from their own copy of the file's bytes.
 * Nothing is stored unless both read the model and, when asked, a texture size was chosen. Returns the new project record; the caller opens it.
 */
export async function importModelFlow(file: ModelFile, deps: ImportModelDeps): Promise<ImportModelResult> {
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return failure('unreadable', 'That file could not be read.');
  }

  const read = await readModel(bytes, deps);
  if (!read.ok) return failure('invalid-model', read.message);
  let textureSizePx: TextureSize | undefined;
  if (deps.chooseTextureSize !== undefined) {
    const chosen = await deps.chooseTextureSize();
    if (chosen === null) return failure('cancelled', 'No project was created.');
    textureSizePx = chosen;
  }
  return storeProject(deps.name ?? nameFromFileName(file.name), bytes, read.mesh, deps.store, textureSizePx);
}

// Both loaders read the model; what they loaded is freed before anyone is asked anything.
async function readModel(bytes: ArrayBuffer, deps: ImportModelDeps): Promise<{ ok: true; mesh: MeshRecord } | { ok: false; message: string }> {
  const geometry = await deps.loadModel(bytes.slice(0));
  if (!geometry.ok) return { ok: false, message: geometry.error.message };
  try {
    const asset = await deps.loadModelAsset(bytes.slice(0));
    if (!asset.ok) return { ok: false, message: asset.error.message };
    asset.value.dispose();
    return { ok: true, mesh: geometry.value.meshRecord };
  } finally {
    geometry.value.geometry.dispose();
  }
}

// The model's own textures stay inside the stored GLB (textures R17); the project keeps no copy of them.
async function storeProject(name: string, bytes: ArrayBuffer, mesh: MeshRecord, store: ImportModelDeps['store'], textureSizePx?: TextureSize): Promise<ImportModelResult> {
  const input: NewProjectInput = {
    name,
    mesh,
    model: new Blob([bytes], { type: 'model/gltf-binary' }),
    generate: { ...NEW_PROJECT_GENERATE_SETTINGS },
    ...(textureSizePx === undefined ? {} : { textureSizePx }),
  };
  try {
    const created = await store.createProject(input);
    return created.ok ? { ok: true, value: created.value } : failure('store-failed', created.error.message);
  } catch {
    return failure('store-failed', 'The project could not be saved.');
  }
}
