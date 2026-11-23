import { SphereGeometry } from 'three';
import { importModelFlow } from '../../src/app/importModelFlow';
import { projectHash } from '../../src/app/router';
import { startApp } from '../../src/app/startApp';
import type { AppBackends } from '../../src/shell/backends/appBackends';
import { KNOWN_MODELS } from '../../src/generation';
import { loadModel } from '../../src/projection/engine';
import { ProjectionSession } from '../../src/projection/engine/ProjectionSession';
import { openBrowserProjectStore } from '../../src/projects/createBrowserProjectStore';
import type { ProjectStore } from '../../src/projects/ProjectStore';
import { storeFailure } from '../../src/projects/storeError';
import { createIndexedDbVaultStorage, KeyVault } from '../../src/keys';
import { loadModelAsset } from '../../src/viewport/loadModelAsset';
import { buildGlb } from '../support/buildGlb';
import { seedMaskSet } from './seedMaskSet';

export const HARNESS_PASSWORD = 'harness-password-1';
const HARNESS_KEY = 'harness-api-key-12345';
const KDF_ITERATIONS = 1000; // the real count would only slow the test down

interface ProviderCall {
  kind: 'enhance' | 'generate';
  prompt: string;
  referenceCount: number;
  model?: string; // the enhancer model the call was asked to use
}
const providerCalls: ProviderCall[] = [];

// A sphere, with UVs unless `?model=nouv` asks for none (the Generate UV flow).
function buildSphereGlb(withUvs: boolean): ArrayBuffer {
  const segments = Number(new URLSearchParams(window.location.search).get('segments')); // `?segments=512` is a dense sphere (about 390k triangles)
  const sphere = Number.isFinite(segments) && segments >= 8 ? new SphereGeometry(1, segments, Math.round(segments * 0.75)) : new SphereGeometry(1, 32, 24);
  return buildGlb([
    {
      name: 'Sphere',
      positions: Array.from(sphere.getAttribute('position').array),
      indices: Array.from(sphere.index!.array),
      ...(withUvs ? { uvs: Array.from(sphere.getAttribute('uv').array) } : {}),
    },
  ]);
}

// `?fault=` switches one failure on for the whole page: the enhancer fails, the image call fails (always, or only the first time), the image comes back
// non-square, the image call waits until it is cancelled, or the disk fills while the returned image is written.
// `disk` fills after the returned image was written (the set record exists and must be removed); `disk-record` fills at the set record itself.
// `key-rejected`: the provider answers every model-list request with an authentication failure (settings R4). `rebuild-failed`: the projection
// session's rebuild after a context loss answers a failure (viewport R23).
type Fault = 'none' | 'enhance' | 'generate' | 'generate-once' | 'validate' | 'stall' | 'disk' | 'disk-record' | 'key-rejected' | 'rebuild-failed';
const FAULT_PARAM = new URLSearchParams(window.location.search).get('fault');
const fault: Fault = (['enhance', 'generate', 'generate-once', 'validate', 'stall', 'disk', 'disk-record', 'key-rejected', 'rebuild-failed'] as const).find((name) => name === FAULT_PARAM) ?? 'none';

if (fault === 'rebuild-failed') {
  ProjectionSession.prototype.rebuild = async () => ({ ok: false, error: { code: 'out-of-memory', message: 'The fake rebuild failed.' } });
}

// The fake model list: the shipped table, so the offline harness shows the same models; a refused key under `?fault=key-rejected`.
const discoverFakeModels: NonNullable<AppBackends['discoverModels']> = async (provider) =>
  fault === 'key-rejected'
    ? { ok: false, error: { category: 'auth', retryable: false, message: 'The provider rejected the API key.' } }
    : { ok: true, value: KNOWN_MODELS.filter((model) => model.provider === provider) };

// `?image=colour`: the image model returns the atlas painted over with a diagonal rainbow, so each layer shows its own colours on the model (a hand check of the blend).
const COLOURED_IMAGE = new URLSearchParams(window.location.search).get('image') === 'colour';
async function paintRainbowOver(atlas: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(atlas);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d')!;
  const gradient = context.createLinearGradient(0, 0, bitmap.width, bitmap.height);
  ['#ff3b30', '#ffd60a', '#34c759', '#0a84ff', '#bf5af2', '#ff3b30'].forEach((colour, index, all) => gradient.addColorStop(index / (all.length - 1), colour));
  context.fillStyle = gradient;
  context.fillRect(0, 0, bitmap.width, bitmap.height);
  return canvas.convertToBlob({ type: 'image/png' });
}

const providerFailure = (message: string) => ({ ok: false as const, error: { category: 'server' as const, retryable: true, message } });
let imageCalls = 0;

async function buildNonSquarePng(): Promise<Blob> {
  const canvas = new OffscreenCanvas(2, 1);
  canvas.getContext('2d')!.fillRect(0, 0, 2, 1);
  return canvas.convertToBlob({ type: 'image/png' });
}

// The fake provider (generate R21): the enhancer prefixes the prompt, the image model returns the atlas it was sent, which is the right size by construction.
const backends = (): AppBackends => ({
  vaultStorage: createIndexedDbVaultStorage(),
  kdfIterations: KDF_ITERATIONS,
  discoverModels: discoverFakeModels,
  createPromptEnhancer: () => ({
    enhance: async (request) => {
      providerCalls.push({ kind: 'enhance', prompt: request.prompt, referenceCount: 0, model: request.model });
      if (fault === 'enhance') return providerFailure('The fake enhancer failed.');
      return { ok: true, value: `enhanced: ${request.prompt}` };
    },
  }),
  createImageGenerator: () => ({
    generate: async (request, context) => {
      providerCalls.push({ kind: 'generate', prompt: request.prompt, referenceCount: request.references.length });
      imageCalls += 1;
      if (fault === 'generate' || (fault === 'generate-once' && imageCalls === 1)) return providerFailure('The fake image model failed.');
      if (fault === 'validate') return { ok: true, value: { blob: await buildNonSquarePng(), mimeType: 'image/png' } };
      if (fault === 'stall') {
        await new Promise<void>((resolve) => context.signal.addEventListener('abort', () => resolve(), { once: true }));
        return { ok: false, error: { category: 'aborted', retryable: false, message: 'Cancelled.' } };
      }
      return { ok: true, value: { blob: COLOURED_IMAGE ? await paintRainbowOver(request.images[0]!) : request.images[0]!, mimeType: 'image/png' } };
    },
  }),
});

// The store the app gets: every file it reads is logged for the probe, and with `?fault=disk` the returned image is written and then the disk
// reports full, so the flow has to delete the set and the file it already wrote.
const fullDiskWrites: { projectId: string; key: string }[] = [];
const blobReads: string[] = [];
let editWrites = 0; // layer values and brush tiles written so far, by the autosave or by leaving a set
function instrumentStore(store: ProjectStore): ProjectStore {
  return new Proxy(store, {
    get(target, property) {
      if (property === 'saveLayerValues' || property === 'saveBrushTiles') {
        return (...args: never[]) => {
          editWrites += 1;
          return (target[property] as (...inner: never[]) => unknown)(...args);
        };
      }
      if (property === 'saveSet' && fault === 'disk-record') return async () => storeFailure('quota-exceeded', 'There is not enough space.');
      if (property === 'readBlob') {
        return async (projectId: string, key: string) => {
          blobReads.push(key);
          return target.readBlob(projectId, key);
        };
      }
      if (property === 'writeBlob' && fault === 'disk') {
        return async (projectId: string, key: string, blob: Blob) => {
          const written = await target.writeBlob(projectId, key, blob);
          if (!key.endsWith('returned.png') || !written.ok) return written;
          fullDiskWrites.push({ projectId, key });
          return storeFailure('quota-exceeded', 'There is not enough space.');
        };
      }
      return Reflect.get(target, property, target);
    },
  });
}

async function sha256Hex(bytes: BufferSource): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Once per browser profile: a vault holding one Gemini key under the harness password, made by the real vault (the app only has to unlock it).
async function seedVault(): Promise<void> {
  const vault = new KeyVault({ storage: createIndexedDbVaultStorage(), requestPassword: async () => ({ password: HARNESS_PASSWORD, confirm: HARNESS_PASSWORD }), kdfIterations: KDF_ITERATIONS, channel: null });
  await vault.refresh();
  if (vault.hasKey('gemini')) return;
  const stored = await vault.setKey('gemini', HARNESS_KEY);
  if (!stored.ok) throw new Error(stored.error.message);
}

async function seedProject(store: ProjectStore, withUvs: boolean): Promise<void> {
  const existing = await store.listProjects();
  if (!existing.ok || existing.value.length > 0) return;
  // `?model=fixture:<file>` seeds one of the real models of tests/fixtures/models instead of the sphere (a hand check on a real mesh).
  const fixture = new URLSearchParams(window.location.search).get('model')?.match(/^fixture:(.+\.glb)$/)?.[1];
  const source = fixture === undefined ? { name: 'Harness sphere.glb', arrayBuffer: async () => buildSphereGlb(withUvs) } : { name: fixture, arrayBuffer: async () => (await fetch(`/tests/fixtures/models/${encodeURIComponent(fixture)}`)).arrayBuffer() };
  const created = await importModelFlow(source, { store, loadModel, loadModelAsset });
  if (!created.ok) throw new Error(created.error.message);
  window.location.hash = projectHash(created.value.id);
}

// Whether the stored GLB file itself has a TEXCOORD_0 attribute on some mesh primitive (its first chunk is the JSON).
async function glbHasUvs(glb: ArrayBuffer): Promise<boolean> {
  const view = new DataView(glb);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, view.getUint32(12, true)))) as { meshes?: { primitives: { attributes: Record<string, number> }[] }[] };
  return (json.meshes ?? []).some((mesh) => mesh.primitives.some((primitive) => 'TEXCOORD_0' in primitive.attributes));
}

async function hashTiles(tiles: { layerIndex: number; tx: number; ty: number; halfFloats: Uint16Array }[]): Promise<string> {
  const ordered = [...tiles].sort((a, b) => a.layerIndex - b.layerIndex || a.ty - b.ty || a.tx - b.tx);
  const parts = ordered.map((tile) => `${tile.layerIndex},${tile.tx},${tile.ty}:${[...tile.halfFloats].join(',')}`);
  return sha256Hex(new TextEncoder().encode(parts.join(';')));
}

// What the store holds, for the test to read: the sets of the first project with their saved state.
function createProbe(store: ProjectStore) {
  return {
    async snapshot() {
      const listed = await store.listProjects();
      const summary = listed.ok ? listed.value[0] : undefined;
      if (summary === undefined) throw new Error('no project');
      const project = await store.loadProject(summary.id);
      if (!project.ok) throw new Error(project.error.message);
      const sets = [];
      for (const id of project.value.setIds) {
        const set = await store.loadSet(id);
        const tiles = await store.loadBrushTiles(id);
        if (!set.ok) throw new Error(set.error.message);
        const bakeKey = project.value.pictures.find((picture) => picture.origin.kind === 'bake' && picture.origin.setId === id)?.blobKey;
        const bake = bakeKey === undefined ? null : await store.readBlob(project.value.id, bakeKey);
        sets.push({
          id,
          prompt: set.value.prompt,
          enhancedPrompt: set.value.enhancedPrompt,
          status: set.value.status,
          baked: set.value.baked !== undefined,
          brushTiles: tiles.ok ? tiles.value.length : -1,
          layerValues: set.value.layerValues.v,
          tilesHash: tiles.ok ? await hashTiles(tiles.value) : null,
          bakeHash: bake === null ? null : await sha256Hex(await bake.arrayBuffer()),
        });
      }
      const model = await store.readBlob(project.value.id, project.value.modelBlobKey);
      return { sets, uvSource: project.value.mesh.uvSource, modelHasUvs: model !== null && (await glbHasUvs(await model.arrayBuffer())), generate: project.value.generate, providerCalls: [...providerCalls] };
    },
    // The files the app has read since the last clear (a read-spy for projects R11).
    editWrites: () => editWrites,
    blobReads: () => [...blobReads],
    clearBlobReads: () => void (blobReads.length = 0),
    // The returned-image files the full-disk fault let through that are still stored (should be none after the flow cleaned up).
    async leftoverFiles() {
      const left: string[] = [];
      for (const { projectId, key } of fullDiskWrites) if ((await store.readBlob(projectId, key)) !== null) left.push(key);
      return left;
    },
  };
}

async function start(): Promise<void> {
  const withUvs = new URLSearchParams(window.location.search).get('model') !== 'nouv';
  const opened = await openBrowserProjectStore();
  if (!opened.ok) throw new Error(opened.error.message);
  await seedVault();
  await seedProject(opened.value, withUvs);
  if (new URLSearchParams(window.location.search).get('seed') === 'mask') {
    const projects = await opened.value.listProjects(); // `?seed=mask`: one stored albedo and one mask set made by the app's own mask run, for entering a mask set
    const first = projects.ok ? projects.value[0] : undefined;
    const loaded = first === undefined ? null : await opened.value.loadProject(first.id);
    if (first !== undefined && loaded !== null && loaded.ok && loaded.value.setIds.length === 0) await seedMaskSet(opened.value, first.id);
  }
  const appStore = instrumentStore(opened.value);
  await startApp(document.getElementById('root')!, { backends: backends(), openStore: async () => ({ ok: true, value: appStore }) });
  Object.assign(window, { appStarted: true, probe: createProbe(opened.value) });
}

void start();
