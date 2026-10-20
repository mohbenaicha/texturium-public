import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import type { BrushTileRecord } from '../../../src/projection/engine';
import { createBrowserProjectStore } from '../../../src/projects/createBrowserProjectStore';
import type { NewProjectInput, NewSetInput, ProjectStore } from '../../../src/projects/ProjectStore';
import { openProjectsDatabase, type ProjectsDatabase } from '../../../src/projects/storage/indexedDbRecords';
import { createMemoryBlobStore, type MemoryBlobStore } from '../../../src/projects/storage/memoryBlobStore';

export interface TestStore {
  store: ProjectStore;
  blobs: MemoryBlobStore;
  database: ProjectsDatabase;
  /** Moves the store's clock forward. */
  advance(seconds: number): void;
}

// A store on a fresh fake IndexedDB and in-memory blobs, with ids `id-1`, `id-2`, ... and a clock the test moves.
export async function createTestStore(): Promise<TestStore> {
  const opened = await openProjectsDatabase(new IDBFactory());
  if (!opened.ok) throw new Error(opened.error.message);
  const blobs = createMemoryBlobStore();
  let counter = 0;
  let time = Date.parse('2026-10-18T10:00:00.000Z');
  const store = createBrowserProjectStore({ database: opened.value, blobs, newId: () => `id-${++counter}`, now: () => new Date(time) });
  return { store, blobs, database: opened.value, advance: (seconds) => void (time += seconds * 1000) };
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
    textures: [
      { materialName: 'Body', channel: 'albedo', width: 1024, height: 1024, colorSpace: 'srgb', blob: bytes(10) },
      { materialName: 'Body', channel: 'normal', width: 1024, height: 1024, colorSpace: 'linear', blob: bytes(11) },
    ],
    generate: { prompt: '', referenceImages: [], channel: 'albedo', provider: 'gemini', modelId: 'gemini-3-pro-image', resolutionKey: '2K', atlasKey: '2K', quality: 'medium' },
    ...overrides,
  };
}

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
  });
  return {
    id,
    createdAt: '2026-10-18T10:00:00.000Z',
    prompt: 'green armour',
    provider: 'gemini',
    modelId: 'gemini-3-pro-image',
    atlas: { sizePx: 2048, cameraIds: ['c0', 'c1'], squarePx: [820, 820], layout: 'trimmed', shrinkShare: 0.25, droppedAuxIds: [] },
    cameras: [camera('c0', 0), camera('c1', 1)],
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
    returnedImage: { blobKey: `sets/${id}/returned.png`, sha256: 'abc123', width: 1024, height: 1024, mime: 'image/png' },
    layerValues: { v: [0.5, 0.25, 0.5, 0.75, 0.5, 0.5] },
    status: 'ready',
    ...overrides,
  };
}

const HALF_ONE = 0x3c00;

export function brushTile(layerIndex: number, tx: number, ty: number, fill: number): BrushTileRecord {
  return { layerIndex, tx, ty, size: 64, halfFloats: new Uint16Array(64 * 64).fill(fill) };
}

export const neutralTile = (layerIndex: number, tx: number, ty: number): BrushTileRecord => brushTile(layerIndex, tx, ty, HALF_ONE);
