import type { loadModel as loadModelGeometry, MeshRecord } from '../projection/engine';
import type { NewProjectInput, NewTextureInput, ProjectStore } from '../projects/ProjectStore';
import type { GenerateSettingsRecord, ProjectRecord } from '../projects/records/projectRecords';
import type { loadModelAsset as loadModelTextures } from '../viewport/loadModelAsset';
import type { ModelTextureRecord } from '../viewport/modelTextures';

export type ImportModelErrorCode = 'unreadable' | 'invalid-model' | 'store-failed';

export interface ImportModelError {
  code: ImportModelErrorCode;
  message: string;
}

export type ImportModelResult = { ok: true; value: ProjectRecord } | { ok: false; error: ImportModelError };

export interface ImportModelDeps {
  store: Pick<ProjectStore, 'createProject'>;
  loadModel: typeof loadModelGeometry;
  loadModelAsset: typeof loadModelTextures;
}

export interface ModelFile {
  name: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

const NEW_PROJECT_GENERATE_SETTINGS: GenerateSettingsRecord = {
  prompt: '',
  referenceImages: [],
  channel: 'albedo',
  provider: 'gemini',
  modelId: 'gemini-3-pro-image',
  resolutionKey: '2K',
  atlasKey: '2K',
  quality: 'medium',
};

const failure = (code: ImportModelErrorCode, message: string): ImportModelResult => ({ ok: false, error: { code, message } });

function nameFromFileName(fileName: string): string {
  const withoutExtension = fileName.replace(/\.[^.]*$/, '').trim();
  return withoutExtension === '' ? 'Untitled' : withoutExtension;
}

/**
 * Creates a project from a GLB: the geometry and UVs come from the engine, the textures from the viewport loader, both from their own copy of the file's bytes.
 * Nothing is stored unless both read the model. Returns the new project record; the caller opens it.
 */
export async function importModelFlow(file: ModelFile, deps: ImportModelDeps): Promise<ImportModelResult> {
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return failure('unreadable', 'That file could not be read.');
  }

  const geometry = await deps.loadModel(bytes.slice(0));
  if (!geometry.ok) return failure('invalid-model', geometry.error.message);
  try {
    const asset = await deps.loadModelAsset(bytes.slice(0));
    if (!asset.ok) return failure('invalid-model', asset.error.message);
    try {
      return await storeProject(file.name, bytes, geometry.value.meshRecord, asset.value.textures, deps.store);
    } finally {
      asset.value.dispose();
    }
  } finally {
    geometry.value.geometry.dispose();
  }
}

async function storeProject(fileName: string, bytes: ArrayBuffer, mesh: MeshRecord, infos: ModelTextureRecord[], store: ImportModelDeps['store']): Promise<ImportModelResult> {
  const textures: NewTextureInput[] = [];
  try {
    for (const info of infos) {
      textures.push({
        materialName: info.materialName,
        channel: info.channel,
        width: info.width,
        height: info.height,
        colorSpace: info.colorSpace === 'srgb' ? 'srgb' : 'linear',
        blob: await info.bytes(),
      });
    }
  } catch {
    return failure('invalid-model', 'A texture in this model could not be read.');
  }
  const input: NewProjectInput = {
    name: nameFromFileName(fileName),
    mesh,
    model: new Blob([bytes], { type: 'model/gltf-binary' }),
    textures,
    generate: { ...NEW_PROJECT_GENERATE_SETTINGS },
  };
  try {
    const created = await store.createProject(input);
    return created.ok ? { ok: true, value: created.value } : failure('store-failed', created.error.message);
  } catch {
    return failure('store-failed', 'The project could not be saved.');
  }
}
