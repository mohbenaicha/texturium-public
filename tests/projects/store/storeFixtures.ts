import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import type { BrushTileRecord } from '../../../src/projection/engine';
import { createBrowserProjectStore } from '../../../src/projects/createBrowserProjectStore';
import type { NewProjectInput, NewSetInput, ProjectStore } from '../../../src/projects/ProjectStore';
import { openProjectsDatabase, type ProjectsDatabase } from '../../../src/projects/storage/indexedDbRecords';
import { createMemoryBlobStore, type MemoryBlobStore } from '../../../src/projects/storage/memoryBlobStore';
import { StoreAbort } from '../../../src/projects/storeError';
import { paletteFor } from '../../../src/materialMasks';
import { omit } from '../projectFixtures';

export interface TestStore {
  store: ProjectStore;
  blobs: MemoryBlobStore;
  database: ProjectsDatabase;
  /** The fake IndexedDB under the database, for a test that reads the raw stored values. */
  factory: IDBFactory;
  /** Moves the store's clock forward. */
  advance(seconds: number): void;
}

// A store on a fresh fake IndexedDB and in-memory blobs, with ids `id-1`, `id-2`, ... and a clock the test moves.
export async function createTestStore(): Promise<TestStore> {
  const factory = new IDBFactory();
  const opened = await openProjectsDatabase(factory);
  if (!opened.ok) throw new Error(opened.error.message);
  const blobs = createMemoryBlobStore();
  let counter = 0;
  let time = Date.parse('2026-10-18T10:00:00.000Z');
  const store = createBrowserProjectStore({ database: opened.value, blobs, newId: () => `id-${++counter}`, now: () => new Date(time) });
  return { store, blobs, database: opened.value, factory, advance: (seconds) => void (time += seconds * 1000) };
}

/** Makes the next read-write transaction do all its work and then fail, so none of its writes are kept (a refused commit). */
export function refuseNextCommit(database: ProjectsDatabase): void {
  const run = database.run.bind(database);
  database.run = (stores, mode, work) => {
    if (mode !== 'readwrite') return run(stores, mode, work);
    database.run = run;
    return run(stores, mode, async (tx) => {
      await work(tx);
      throw new StoreAbort({ code: 'quota-exceeded', message: 'The commit was refused (simulated).' });
    });
  };
}

export const bytes = (...values: number[]): Blob => new Blob([new Uint8Array(values)]);

export async function blobBytes(blob: Blob | null): Promise<number[] | null> {
  return blob ? Array.from(new Uint8Array(await blob.arrayBuffer())) : null;
}

export function sampleNewProject(overrides: Partial<NewProjectInput> = {}): NewProjectInput {
  return {
    name: 'Skarrik helmet',
    mesh: { id: 'mesh-1', name: 'helmet', vertexCount: 120, triangleCount: 200, uvSource: 'file' },
    model: bytes(1, 2, 3, 4),
    generate: { prompt: '', referenceImages: [], channel: 'albedo', normalDetail: 2, provider: 'gemini', modelId: 'gemini-3-pro-image', resolutionKey: '2K', atlasKey: '2K', atlasRender: 'grey', tileBorder: true, quality: 'medium', mode: 'standard', customPlan: null, customSetups: [] },
    ...overrides,
  };
}

/** The six core cameras of a set, in layer order (custom R26). */
export const CORE_IDS = ['c0', 'c1', 'c2', 'c3', 'c4', 'c5'];

export function sampleNewSet(id: string, overrides: Partial<NewSetInput> = {}): NewSetInput {
  const camera = (cameraId: string, layerIndex: number) => ({
    id: cameraId,
    role: 'core' as const,
    layerIndex,
    name: `View ${layerIndex}`,
    azimuthDeg: layerIndex * 90,
    elevationDeg: 0,
    frustum: { left: -1, right: 1, bottom: -1, top: 1, near: 0.1, far: 10 },
    position: [0, 0, 5] as [number, number, number],
    target: [0, 0, 0] as [number, number, number],
    cropRect: { x: 0, y: 0, w: 0.4, h: 0.4 },
    trimRect: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
    imageIndex: 0,
  });
  return {
    id,
    kind: 'albedo',
    createdAt: '2026-10-18T10:00:00.000Z',
    prompt: 'green armour',
    provider: 'gemini',
    modelId: 'gemini-3-pro-image',
    atlases: [{ canvas: { width: 2048, height: 2048 }, kind: 'core', cameraIds: CORE_IDS, squarePx: CORE_IDS.map(() => 820), layout: 'trimmed', shrinkShare: 0.25, droppedAuxIds: [] }],
    cameras: CORE_IDS.map((cameraId, layerIndex) => camera(cameraId, layerIndex)),
    selection: {
      options: { stopRule: 'goal', goalPct: 98, minGainPct: 1, maxAux: 30, extraCandidates: false },
      auxCameraIds: [],
      requiredAuxCount: 0,
      baseCoveragePct: 80,
      finalCoveragePct: 98,
      stopReason: 'goal',
      candidateCount: 40,
      idRenderSizePx: 1536,
    },
    images: [{ blobKey: `sets/${id}/images/0`, sha256: 'abc123', width: 1024, height: 1024, mime: 'image/png' }],
    sheetRequests: [{ provider: 'gemini', modelId: 'gemini-3-pro-image', resolutionKey: '2K', quality: 'medium' }],
    layerValues: { v: [0.5, 0.25, 0.5, 0.75, 0.5, 0.5] },
    status: 'ready',
    ...overrides,
  };
}

/** A two-image set: c0 to c2 on image 0, c3 and c4 on image 1 (a portrait canvas, asked at low quality); c5 has no image (custom R22, R25). */
export function sampleTwoImageSet(id: string): NewSetInput {
  const base = sampleNewSet(id);
  const request = base.sheetRequests[0]!;
  const imageOf = [0, 0, 0, 1, 1, null];
  return sampleNewSet(id, {
    atlases: [
      { ...base.atlases[0]!, cameraIds: ['c0', 'c1', 'c2'], squarePx: [900, 900, 900] },
      { ...base.atlases[0]!, canvas: { width: 1024, height: 1536 }, cameraIds: ['c3', 'c4'], squarePx: [700, 700] },
    ],
    cameras: base.cameras.map((camera, index) => ({ ...camera, imageIndex: imageOf[index]! })),
    images: [base.images[0]!, { ...base.images[0]!, blobKey: `sets/${id}/images/1`, sha256: 'def456', width: 1024, height: 1536 }],
    sheetRequests: [request, { ...request, quality: 'low' }],
    enhancedPrompt: 'richer',
  });
}

/** A set as version 1 of the app stored it: one `atlas` with a square `sizePx`, one `returnedImage`, cameras without an image index. */
export function sampleStoredV1Set(id: string, projectId: string): Record<string, unknown> {
  const set = sampleNewSet(id);
  const { canvas, cameraIds, squarePx, layout, shrinkShare, droppedAuxIds } = set.atlases[0]!;
  return {
    ...omit(omit(omit(omit(set, 'atlases'), 'images'), 'sheetRequests'), 'cameras'),
    schemaVersion: 1,
    projectId,
    atlas: { sizePx: canvas.width, cameraIds, squarePx, layout, shrinkShare, droppedAuxIds },
    cameras: set.cameras.map((camera) => omit(camera, 'imageIndex')),
    returnedImage: { ...set.images[0]!, blobKey: `sets/${id}/returned.png` },
  };
}

const HALF_ONE = 0x3c00;

export function brushTile(layerIndex: number, tx: number, ty: number, fill: number): BrushTileRecord {
  return { layerIndex, tx, ty, size: 64, halfFloats: new Uint16Array(64 * 64).fill(fill) };
}

export const neutralTile = (layerIndex: number, tx: number, ty: number): BrushTileRecord => brushTile(layerIndex, tx, ty, HALF_ONE);

/** A mask set of three components: the albedo set's cameras and image, a plan in place of an enhanced prompt (mask-mode R21). */
export function sampleNewMaskSet(id: string, overrides: Partial<NewSetInput> = {}): NewSetInput {
  const components = [0, 1, 2].map((k) => ({ id: `${id}#${k}`, name: `part ${k}`, description: `what part ${k} is`, location: `where part ${k} is` }));
  return sampleNewSet(id, { kind: 'mask', maskPlan: { albedoPictureId: 'pic-1', describeModelId: 'gpt-image-2.5-sunburst', userPrompt: '', components, palette: paletteFor(3) }, ...overrides });
}
