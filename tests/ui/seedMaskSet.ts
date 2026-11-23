import { WebGLRenderer } from 'three';
import { runMaskGenerate, type MaskRunDeps } from '../../src/app/generate/runMaskGenerate';
import { toPictureTargets } from '../../src/app/generate/findSourceAlbedo';
import { waitForPaint } from '../../src/app/waitForPaint';
import { loadBaseMaterials } from '../../src/materialMasks/table/loadBaseMaterials';
import { loadMaterialVectors } from '../../src/materialMasks/table/loadMaterialVectors';
import { paletteFor } from '../../src/materialMasks';
import { captureAtlas, captureLabelledSheet, chooseCameras, createDefaultLayerValues, createSession, loadModel, validateReturned } from '../../src/projection/engine';
import type { ProjectStore } from '../../src/projects/ProjectStore';
import { resolved } from '../keys/fakeResolveKey';
import { minimalAlbedoSet } from '../gpu/masksProjectLiveHarness';

const IMAGE_MODEL = 'gpt-image-2.5-sunburst';
const SIZE = 1024;
const okVoid = { ok: true as const, value: undefined };
const COMPONENTS = [
  { name: 'Left part', description: 'the left half of the sphere', location: 'left' },
  { name: 'Right part', description: 'the right half of the sphere', location: 'right' },
  { name: 'Middle band', description: 'a band around the middle', location: 'middle' },
];

async function paintAlbedo(): Promise<Blob> {
  const canvas = new OffscreenCanvas(SIZE, SIZE);
  const context = canvas.getContext('2d')!;
  const gradient = context.createLinearGradient(0, 0, SIZE, SIZE);
  gradient.addColorStop(0, '#6d5a3a');
  gradient.addColorStop(1, '#3a6d4a');
  context.fillStyle = gradient;
  context.fillRect(0, 0, SIZE, SIZE);
  return canvas.convertToBlob({ type: 'image/png' });
}

// The image model's answer: the atlas it was sent painted in three vertical bands of the palette colours, so every layer shows more than one material and the set is a real mask set.
async function paintBands(atlas: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(atlas);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d')!;
  const palette = paletteFor(COMPONENTS.length);
  palette.forEach((entry, index) => {
    context.fillStyle = entry.hex;
    context.fillRect((bitmap.width * index) / palette.length, 0, bitmap.width / palette.length + 1, bitmap.height);
  });
  bitmap.close();
  return canvas.convertToBlob({ type: 'image/png' });
}

// Harness only: one stored albedo on the project's model and one mask set made by the app's own mask run (fake describe and image answers), so a UI test can enter a mask set.
export async function seedMaskSet(store: ProjectStore, projectId: string): Promise<void> {
  const project = await store.loadProject(projectId);
  if (!project.ok) throw new Error(project.error.message);
  const glb = await store.readBlob(projectId, project.value.modelBlobKey);
  if (glb === null) throw new Error('the model file is missing');
  const loaded = await loadModel(await glb.arrayBuffer());
  if (!loaded.ok) throw new Error(loaded.error.message);
  const materials = toPictureTargets([{ index: 0, name: 'material 0' }]);

  if (!(await store.saveSet(projectId, minimalAlbedoSet('albedo-set'))).ok) throw new Error('the source albedo set could not be stored');
  const baked = await store.saveBake('albedo-set', await paintAlbedo(), SIZE);
  if (!baked.ok) throw new Error(baked.error.message);
  const applied = await store.applyPicture(projectId, baked.value.id, materials);
  if (!applied.ok) throw new Error(applied.error.message);

  const deps: MaskRunDeps = {
    renderer: new WebGLRenderer({ canvas: document.createElement('canvas') }),
    model: loaded.value,
    engine: { chooseCameras, captureAtlas, captureLabelledSheet, validateReturned, createSession, createDefaultLayerValues },
    createImageGenerator: () => ({ generate: async (request) => ({ ok: true, value: { blob: await paintBands(request.images[0]!), mimeType: 'image/png' } }) }),
    createPromptEnhancer: () => ({ enhance: async () => ({ ok: true, value: JSON.stringify(COMPONENTS) }) }),
    keys: { ensureUnlocked: async () => okVoid, resolveKey: async () => resolved('harness-key') } as unknown as MaskRunDeps['keys'],
    store,
    ensureMasksPackage: async () => undefined,
    matching: { loadTable: loadBaseMaterials, loadVectors: loadMaterialVectors },
    decodeImage: (blob) => createImageBitmap(blob),
    waitForPaint,
    report: () => undefined,
    onSheetCaptured: () => undefined,
    onComponents: () => undefined,
    onAtlasCaptured: () => undefined,
    onImageReturned: () => undefined,
    signal: AbortSignal.timeout(120_000),
    newId: () => crypto.randomUUID(),
    now: () => new Date(),
  };
  const outcome = await runMaskGenerate(
    { projectId, prompt: 'a banded sphere', provider: 'openai', modelId: IMAGE_MODEL, resolutionKey: '1K', sizePx: SIZE, atlasSizePx: SIZE, quality: 'low', describe: { provider: 'openai', modelId: 'gpt-6-luna' }, describeLevel: null, enhancerImageMaxPx: 1024, materials },
    deps,
  );
  if (!outcome.ok) throw new Error(`mask seed failed at ${outcome.step}: ${outcome.error.message}`);
  outcome.value.session.dispose(); // the set is stored; the test enters it from the Projections tab
}
