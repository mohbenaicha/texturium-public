import { describe, expect, it, vi } from 'vitest';
import { keepCustomSet, type KeepCustomDeps } from '../../../src/app/generate/keepCustomSet';
import type { RunMeasurements, SheetJob, SheetProgress } from '../../../src/app/generate/customTypes';
import type { CameraRecord, CapturedSheet, ProjectionSession, RigCameraRecord, SelectionResult } from '../../../src/projection/engine';
import { createTestStore, sampleNewProject, type TestStore } from './storeFixtures';

// Custom R20 decision: the orphan sweep needs no list of in-flight keeps. Leaving the project aborts the run, and a keep that was left behind
// ends abandoned (no record, no file) whatever a sweep of the next visit did to its files. These tests run the real keep on the real store.

const rig = (id: string) => ({ id, name: id }) as unknown as RigCameraRecord;
const measurements: RunMeasurements = {
  selection: { selection: { options: {}, auxCameraIds: [], requiredAuxCount: 0 }, cameras: [0, 1, 2, 3, 4, 5].map((i) => rig(`core-${i}`)) } as unknown as SelectionResult,
  trims: [0, 1, 2, 3, 4, 5].map(() => ({ x: 0, y: 0, w: 0.5, h: 0.5 })),
};
const sheet = (ids: string[], index: number, label: string): SheetProgress => ({
  captured: { png: new Blob(['p']), canvas: { width: 1, height: 1 }, renderCanvas: { width: 10, height: 10 }, kind: 'core', squarePx: ids.map(() => 5), cameras: ids.map((id) => ({ ...rig(id), cropRect: { x: 0, y: 0, w: 1, h: 1 }, trimRect: { x: 0, y: 0, w: 1, h: 1 }, imageIndex: index }) as unknown as CameraRecord) } as CapturedSheet,
  image: { blob: new Blob([label], { type: 'image/png' }), mimeType: 'image/png', record: { sha256: label, width: 30 + index, height: 20, mime: 'image/png' } },
});
const jobOf = (index: number, cameras: number[]): SheetJob => ({ index, kind: 'core', settings: { provider: 'openai', modelId: 'm', resolutionKey: '1K', quality: null }, cameras, fit: {} as SheetJob['fit'], trims: [], expectedAspect: 1.5 });
const keepArgs = () => ({
  projectId: 'id-1',
  prompt: 'steel',
  enhancedPrompt: 'rusty steel',
  jobs: [jobOf(0, [0, 1, 2]), jobOf(1, [3, 4, 5])],
  measurements,
  progress: [sheet(['core-0', 'core-1', 'core-2'], 0, 'first'), sheet(['core-3', 'core-4', 'core-5'], 1, 'second')],
});

async function storeWithProject(): Promise<TestStore> {
  const test = await createTestStore();
  const created = await test.store.createProject(sampleNewProject());
  if (!created.ok) throw new Error('create failed');
  return test;
}

// The stored record as written, whatever the reader makes of the stand-in cameras used here.
async function hasStoredRecord({ database }: TestStore, setId: string): Promise<boolean> {
  const found = await database.run(['sets'], 'readonly', (tx) => tx.get('sets', setId));
  return found.ok && found.value !== undefined;
}

function depsOver(test: TestStore, controller: AbortController, afterBlob: (key: string) => Promise<void>): KeepCustomDeps {
  const session = { dispose: vi.fn() } as unknown as ProjectionSession;
  return {
    renderer: {} as KeepCustomDeps['renderer'],
    model: {} as KeepCustomDeps['model'],
    engine: {
      createDefaultLayerValues: () => ({ v: [1, 1, 1, 1, 1, 1] }) as never,
      createSession: (async () => ({ ok: true, value: session })) as unknown as KeepCustomDeps['engine']['createSession'],
    },
    store: {
      writeBlob: async (projectId, key, blob) => {
        const written = await test.store.writeBlob(projectId, key, blob);
        await afterBlob(key);
        return written;
      },
      saveSet: (projectId, set) => test.store.saveSet(projectId, set),
      deleteSet: (setId, listedIn) => test.store.deleteSet(setId, listedIn),
      sweepOrphanSetFiles: (projectId, onlySetId) => test.store.sweepOrphanSetFiles(projectId, onlySetId),
    },
    decodeImage: async () => ({ close() {} }) as unknown as ImageBitmap,
    waitForPaint: async () => undefined,
    report: () => undefined,
    signal: controller.signal,
    newId: () => 'set-9',
    now: () => new Date('2026-11-02T00:00:00.000Z'),
  };
}

describe('the orphan sweep and a keep in flight (custom R20)', () => {
  it('custom R20 a keep left behind by a visit that was closed ends with no record and no file even when the next visit swept its first image mid-write', async () => {
    const test = await storeWithProject();
    const controller = new AbortController();
    let swept = false;
    const deps = depsOver(test, controller, async (key) => {
      if (swept || !key.endsWith('/images/0')) return;
      swept = true;
      controller.abort(); // the user leaves the project (generate R18): the run is aborted ...
      expect(await test.store.sweepOrphanSetFiles('id-1')).toEqual({ ok: true, value: { deleted: 1 } }); // ... and the next visit's sweep removes the record-less folder
    });
    const result = await keepCustomSet(keepArgs(), deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'aborted' } });
    expect(await test.blobs.list('id-1', 'sets/')).toEqual([]);
    const loaded = await test.store.loadSet('set-9');
    expect(!loaded.ok && loaded.error.code).toBe('not-found');
    const project = await test.store.loadProject('id-1');
    expect(project.ok && project.value.setIds).toEqual([]);
  });

  it('custom R20 a keep aborted after its last file, before its record, leaves no file behind', async () => {
    const test = await storeWithProject();
    const controller = new AbortController();
    const deps = depsOver(test, controller, async (key) => {
      if (key.endsWith('/images/1')) controller.abort(); // the leave arrives after the last file, before the record
    });
    const result = await keepCustomSet(keepArgs(), deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'aborted' } });
    expect(await test.blobs.list('id-1', 'sets/')).toEqual([]);
    expect(await hasStoredRecord(test, 'set-9')).toBe(false);
  });

  it('custom R20 a sweep after a finished keep leaves its record and every image file', async () => {
    const test = await storeWithProject();
    const result = await keepCustomSet(keepArgs(), depsOver(test, new AbortController(), async () => undefined));
    expect(result).toMatchObject({ ok: true });
    expect(await test.store.sweepOrphanSetFiles('id-1')).toEqual({ ok: true, value: { deleted: 0 } });
    expect((await test.blobs.list('id-1', 'sets/')).sort()).toEqual(['sets/set-9/images/0', 'sets/set-9/images/1']);
    expect(await hasStoredRecord(test, 'set-9')).toBe(true);
  });
});
