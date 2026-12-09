import { describe, expect, it, vi } from 'vitest';
import { paletteFor } from '../../../src/materialMasks';
import { keepCustomSet, type KeepCustomDeps } from '../../../src/app/generate/keepCustomSet';
import type { RunMeasurements, SheetJob, SheetProgress } from '../../../src/app/generate/customTypes';
import type { CameraRecord, CapturedSheet, ProjectionSession, RigCameraRecord, SelectionResult, SetImages } from '../../../src/projection/engine';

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
const jobs = [jobOf(0, [0, 1, 2]), jobOf(1, [3, 4, 5])];
const progress = (): SheetProgress[] => [sheet(['core-0', 'core-1', 'core-2'], 0, 'first'), sheet(['core-3', 'core-4', 'core-5'], 1, 'second')];
const args = { projectId: 'p1', prompt: 'steel', enhancedPrompt: 'rusty steel', jobs, measurements };

interface Options { saveFails?: boolean; writeFailsAt?: number; sessionFails?: boolean; abortDuringSession?: boolean }
function setup(options: Options = {}) {
  const log: string[] = [];
  const files = new Set<string>();
  const records = new Set<string>();
  const controller = new AbortController();
  const session = { dispose: vi.fn() } as unknown as ProjectionSession;
  let given: SetImages | undefined;
  const deps: KeepCustomDeps = {
    renderer: {} as KeepCustomDeps['renderer'],
    model: {} as KeepCustomDeps['model'],
    engine: {
      createDefaultLayerValues: () => ({ v: [1, 1, 1, 1, 1, 1] }) as never,
      createSession: (async (_renderer: unknown, _model: unknown, _set: unknown, images: SetImages) => {
        log.push('createSession');
        given = images;
        if (options.abortDuringSession) controller.abort();
        return options.sessionFails ? { ok: false, error: { code: 'out-of-memory', message: 'no memory' } } : { ok: true, value: session };
      }) as unknown as KeepCustomDeps['engine']['createSession'],
    },
    store: {
      // Faithful to the real store (projects/operations/setOperations): a file is on disk once written; deleteSet removes a set's files only
      // when its record exists (it finds nothing otherwise); the sweep removes the files of folders that have no record.
      writeBlob: async (_projectId, key) => {
        log.push(`blob ${key}`);
        if (options.writeFailsAt !== undefined && key.endsWith(`/${options.writeFailsAt}`)) return { ok: false, error: { code: 'quota-exceeded', message: 'disk full' } };
        files.add(key);
        return { ok: true, value: undefined };
      },
      saveSet: async (_projectId, record) => {
        log.push('record');
        if (options.saveFails) return { ok: false, error: { code: 'storage-unavailable', message: 'offline' } };
        records.add(record.id);
        return { ok: true, value: undefined };
      },
      deleteSet: async (setId) => {
        log.push(`delete ${setId}`);
        if (records.has(setId)) {
          records.delete(setId);
          for (const key of [...files]) if (key.startsWith(`sets/${setId}/`)) files.delete(key);
        }
        return { ok: true, value: undefined };
      },
      sweepOrphanSetFiles: async (_projectId, setId) => {
        log.push(`sweep ${setId}`);
        let deleted = 0;
        for (const key of [...files]) {
          if (!key.startsWith(`sets/${setId}/`) || records.has(setId ?? '')) continue;
          files.delete(key);
          deleted += 1;
        }
        return { ok: true, value: { deleted } };
      },
    },
    decodeImage: async (image) => ({ decoded: await image.text(), close() {} }) as unknown as ImageBitmap,
    waitForPaint: async () => { log.push('paint'); },
    report: () => undefined,
    signal: controller.signal,
    newId: () => 'set-9',
    now: () => new Date('2026-11-02T00:00:00.000Z'),
  };
  return { deps, log, session, files, records, given: () => given };
}

describe('keepCustomSet', () => {
  it('custom R20 writes every image file first, then the record, then enters the set', async () => {
    const { deps, log, session, files, records } = setup();
    const result = await keepCustomSet({ ...args, progress: progress() }, deps);
    expect([...files]).toEqual(['sets/set-9/images/0', 'sets/set-9/images/1']);
    expect([...records]).toEqual(['set-9']);
    expect(log).toEqual(['blob sets/set-9/images/0', 'blob sets/set-9/images/1', 'record', 'paint', 'createSession']);
    expect(result).toMatchObject({ ok: true, value: { session, set: { id: 'set-9', projectId: 'p1', schemaVersion: 5 } } });
  });

  it('engine R69 an albedo set from a custom run is made with the level rule', async () => {
    const { deps } = setup();
    expect(await keepCustomSet({ ...args, progress: progress() }, deps)).toMatchObject({ ok: true, value: { set: { kind: 'albedo', blendRule: 'level' } } });
  });

  it('custom R21 the session is given the images lazily, with their stored sizes, decoded one at a time from the validated files', async () => {
    const { deps, given } = setup();
    await keepCustomSet({ ...args, progress: progress() }, deps);
    const images = given()!;
    expect(images.sizes).toEqual([{ width: 30, height: 20 }, { width: 31, height: 20 }]);
    const opened = await images.open(1);
    expect(opened).toMatchObject({ ok: true, value: { decoded: 'second' } });
  });

  it('custom R25 an image that cannot be decoded is an image-unreadable result, not a throw', async () => {
    const { deps, given } = setup();
    await keepCustomSet({ ...args, progress: progress() }, { ...deps, decodeImage: async () => { throw new Error('bad bytes'); } });
    expect(await given()!.open(0)).toMatchObject({ ok: false, error: { code: 'image-unreadable' } });
  });

  it('custom R20 a file that cannot be written leaves no record and removes the folder', async () => {
    const { deps, log, files, records } = setup({ writeFailsAt: 1 });
    const result = await keepCustomSet({ ...args, progress: progress() }, deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'storage-failed', retryable: true } });
    expect([...files, ...records]).toEqual([]); // the first file was written and is gone again: deleteSet found no record, the sweep removed it
    expect(log).not.toContain('record');
    expect(log).toContain('delete set-9');
    expect(log.at(-1)).toBe('sweep set-9'); // no record exists, so deleteSet finds nothing: the folder's files go by the sweep
  });

  it('custom R20 a record that cannot be saved removes the files already written', async () => {
    const { deps, log, files, records } = setup({ saveFails: true });
    const result = await keepCustomSet({ ...args, progress: progress() }, deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'storage-failed' } });
    expect([...files, ...records]).toEqual([]);
    expect(log.slice(-2)).toEqual(['delete set-9', 'sweep set-9']);
    expect(log).not.toContain('createSession');
  });

  it('custom R20 a session that cannot be created deletes the set again', async () => {
    const { deps, log, files, records } = setup({ sessionFails: true });
    const result = await keepCustomSet({ ...args, progress: progress() }, deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'engine' } });
    expect([...files, ...records]).toEqual([]); // the record existed, so deleteSet removed the record and its files
    expect(log.slice(-2)).toEqual(['delete set-9', 'sweep set-9']);
  });

  it('custom R16 a cancel before anything is written writes nothing', async () => {
    const { deps, log } = setup();
    const controller = new AbortController();
    controller.abort();
    const result = await keepCustomSet({ ...args, progress: progress() }, { ...deps, signal: controller.signal });
    expect(result).toMatchObject({ ok: false, error: { category: 'aborted' } });
    expect(log).toEqual([]);
  });

  it('custom R16 a cancel while the session is built disposes it and deletes the set', async () => {
    const { deps, log, session, files, records } = setup({ abortDuringSession: true });
    const result = await keepCustomSet({ ...args, progress: progress() }, deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'aborted' } });
    expect([...files, ...records]).toEqual([]);
    expect(session.dispose).toHaveBeenCalled();
    expect(log.slice(-2)).toEqual(['delete set-9', 'sweep set-9']);
  });

  it('custom R29 only the sheets with a validated image are written, under their new numbers', async () => {
    const { deps, log } = setup();
    const kept = progress();
    delete kept[0]!.image;
    const result = await keepCustomSet({ ...args, progress: kept }, deps);
    expect(log.filter((entry) => entry.startsWith('blob'))).toEqual(['blob sets/set-9/images/0']);
    expect(result.ok).toBe(true);
  });
});

describe('keepCustomSet for a mask run (mask-generation R22)', () => {
  const components = [
    { id: 'c-steel', name: 'steel', description: 'grey metal', location: 'front: body' },
    { id: 'c-leather', name: 'leather', description: 'brown straps', location: 'front: belt' },
  ];
  const maskPlan = { albedoPictureId: 'pic-1', describeModelId: 'gpt-6-luna', userPrompt: 'a chest', components, palette: paletteFor(2) };

  it('mask-generation R22 saves a mask set with one image per sheet, the plan and no enhanced prompt, and opens the session with the palette and the underlay', async () => {
    const { deps, session } = setup();
    const saved: Record<string, unknown>[] = [];
    const seen: { set: Record<string, unknown>; options: unknown }[] = [];
    const store = { ...deps.store, saveSet: async (_project: string, record: never) => { saved.push(record); return { ok: true as const, value: undefined }; } };
    const engine = { ...deps.engine, createSession: (async (_r: unknown, _m: unknown, set: Record<string, unknown>, _i: unknown, _t: unknown, _h: unknown, options: unknown) => { seen.push({ set, options }); return { ok: true, value: session }; }) as unknown as KeepCustomDeps['engine']['createSession'] };
    const underlay = { close() {} } as unknown as ImageBitmap;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped on purpose
    const { enhancedPrompt: _ignored, ...rest } = args;
    const result = await keepCustomSet({ ...rest, prompt: 'a chest', progress: progress(), mask: { plan: maskPlan, underlay } }, { ...deps, store, engine });
    expect(result.ok).toBe(true);
    expect(saved[0]).toMatchObject({ kind: 'mask', prompt: 'a chest', maskPlan });
    expect(saved[0]).not.toHaveProperty('enhancedPrompt');
    expect(saved[0]).not.toHaveProperty('blendRule'); // engine R69: never on a mask set
    expect((saved[0]!.images as unknown[]).length).toBe(2);
    expect((saved[0]!.sheetRequests as unknown[]).length).toBe(2);
    expect(seen[0]!.set.palette).toEqual(maskPlan.palette);
    expect(seen[0]!.options).toEqual({ underlay });
  });

  it('mask-generation R22 without a mask plan the set stays an albedo set (no palette, no underlay)', async () => {
    const { deps, session } = setup();
    const seen: unknown[][] = [];
    const engine = { ...deps.engine, createSession: (async (...given: unknown[]) => { seen.push(given); return { ok: true, value: session }; }) as unknown as KeepCustomDeps['engine']['createSession'] };
    await keepCustomSet({ ...args, progress: progress() }, { ...deps, engine });
    expect(seen[0]![2]).not.toHaveProperty('palette');
    expect(seen[0]![6]).toBeUndefined();
  });
});
