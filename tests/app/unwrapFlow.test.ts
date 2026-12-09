import { BufferGeometry, Vector3 } from 'three';
import { describe, expect, it, vi, type Mock } from 'vitest';
import { runUnwrap, type UnwrapDeps } from '../../src/app/unwrapFlow';
import type { EngineError, LoadedModel, UnwrapOptions } from '../../src/projection/engine';
import type { ProjectRecord } from '../../src/projects/records/projectRecords';
import { sampleProjectRecord } from '../projects/projectFixtures';

const callsOf = (fn: unknown): unknown[][] => (fn as Mock).mock.calls;
const OPTIONS: UnwrapOptions = { resolution: 1024, paddingTexels: 5 };
const GLB = new Uint8Array([1, 2, 3, 4]).buffer;
const engineError = (code: EngineError['code']): EngineError => ({ code, message: `engine ${code}`, detail: 'why' });

const loaded: LoadedModel = {
  geometry: new BufferGeometry(),
  meshRecord: { id: 'mesh-1', name: 'plate', vertexCount: 10, triangleCount: 4, uvSource: 'none' },
  bounds: { center: new Vector3(), radius: 1 },
};
const unwrapped: LoadedModel = {
  geometry: new BufferGeometry(),
  meshRecord: { id: 'mesh-1', name: 'plate', vertexCount: 14, triangleCount: 4, uvSource: 'generated', unwrap: { options: OPTIONS, vertsBefore: 10, vertsAfter: 14, ms: 3, library: 'xatlasjs', libraryVersion: '0.2.0' } },
  bounds: { center: new Vector3(), radius: 1 },
};

// A project with a file texture and a baked one, so what the flow keeps and drops can be seen.
const project = (): ProjectRecord => {
  const base = sampleProjectRecord();
  return { ...base, mesh: { ...base.mesh, uvSource: 'none' }, setIds: ['s1'], thumbnailKey: 'thumbnail.jpg' };
};

function harness(patch: { store?: Partial<UnwrapDeps['store']>; engine?: Partial<UnwrapDeps['engine']> } = {}) {
  let stored = project(); // a store that behaves like the real one: the replace changes what loadProject returns
  const raw = {
    store: {
      loadProject: vi.fn(async () => ({ ok: true as const, value: stored })),
      readBlob: vi.fn(async () => new Blob(['model-bytes'])),
      writeBlob: vi.fn(async () => ({ ok: true as const, value: undefined })),
      replaceProjectModel: vi.fn(async (_id: string, model: { modelBlobKey: string; mesh: ProjectRecord['mesh'] }) => {
        stored = { ...stored, ...model, slots: [] };
        return { ok: true as const, value: undefined };
      }),
      ...patch.store,
    },
    engine: {
      loadModel: vi.fn(async () => ({ ok: true as const, value: loaded })),
      ensureUvs: vi.fn(async (_model: LoadedModel, _options: UnwrapOptions, hooks: { onProgress?: (u: { phase: string; fraction: number }) => void } = {}) => {
        hooks.onProgress?.({ phase: 'Unwrapping', fraction: 0.5 });
        return { ok: true as const, value: unwrapped };
      }),
      exportModelGlb: vi.fn(async () => ({ ok: true as const, value: GLB })),
      ...patch.engine,
    },
  };
  const progress: number[] = [];
  const deps = { store: raw.store, engine: raw.engine, newId: () => 'fresh', report: (fraction: number) => progress.push(fraction) } as unknown as UnwrapDeps;
  return { raw, deps, progress };
}

describe('runUnwrap: hidden parts (mesh edit R32)', () => {
  it('R32 loads the model with every triangle, hidden ones included, so the whole model is unwrapped', async () => {
    const h = harness();
    await runUnwrap('p1', OPTIONS, h.deps);
    expect(callsOf(h.raw.engine.loadModel)[0]![1]).toEqual({ includeHidden: true });
  });
});

describe('runUnwrap: success (generate R17)', () => {
  it('R17 writes the exported GLB under a fresh key, then has the store replace the model with that key and the generated mesh', async () => {
    const h = harness();
    const result = await runUnwrap('p1', OPTIONS, h.deps);
    expect(result.ok).toBe(true);
    const [key, blob] = callsOf(h.raw.store.writeBlob)[0]!.slice(1) as [string, Blob];
    expect(key).toBe('model-fresh.glb');
    expect(await blob.arrayBuffer()).toEqual(GLB);
    expect(callsOf(h.raw.store.replaceProjectModel)).toEqual([['p1', { modelBlobKey: 'model-fresh.glb', mesh: unwrapped.meshRecord, textureSizePx: 1024 }]]); // projects R18
  });

  it('R17 returns the project as the store now holds it: new model and mesh, no slots, the pictures and the rest as they were', async () => {
    const h = harness();
    const result = await runUnwrap('p1', OPTIONS, h.deps);
    if (!result.ok) throw new Error('unwrap failed');
    expect(result.value).toMatchObject({ modelBlobKey: 'model-fresh.glb', mesh: unwrapped.meshRecord, slots: [] });
    const before = project();
    expect(result.value.textureSizePx).toBe(OPTIONS.resolution); // projects R18
    const { textureSizePx: _size, ...kept } = result.value;
    expect({ ...kept, mesh: before.mesh, modelBlobKey: before.modelBlobKey, slots: before.slots }).toEqual(before);
  });

  it('textures R19 when the store cannot be read back, the record built here has no slots and keeps the pictures', async () => {
    const loadProject = vi.fn().mockResolvedValueOnce({ ok: true as const, value: project() }).mockResolvedValueOnce({ ok: false as const, error: { code: 'storage-unavailable', message: 'gone' } });
    const h = harness({ store: { loadProject } });
    const result = await runUnwrap('p1', OPTIONS, h.deps);
    if (!result.ok) throw new Error('unwrap failed');
    expect(result.value).toMatchObject({ modelBlobKey: 'model-fresh.glb', slots: [] });
    expect(result.value.pictures).toEqual(project().pictures);
  });

  it('R17 returns the project as the store holds it after the replace, so edits saved during the unwrap are not lost', async () => {
    const committed = { ...project(), name: 'edited meanwhile', modelBlobKey: 'model-fresh.glb', mesh: unwrapped.meshRecord };
    const loadProject = vi.fn()
      .mockResolvedValueOnce({ ok: true as const, value: project() })
      .mockResolvedValueOnce({ ok: true as const, value: committed });
    const h = harness({ store: { loadProject } });
    const result = await runUnwrap('p1', OPTIONS, h.deps);
    expect(result).toEqual({ ok: true, value: committed });
  });

  it('R17 if the committed record cannot be read back the unwrap still succeeds with the record it computed', async () => {
    const loadProject = vi.fn()
      .mockResolvedValueOnce({ ok: true as const, value: project() })
      .mockResolvedValueOnce({ ok: false as const, error: { code: 'storage-unavailable' as const, message: 'No storage.' } });
    const h = harness({ store: { loadProject } });
    const result = await runUnwrap('p1', OPTIONS, h.deps);
    expect(result).toMatchObject({ ok: true, value: { modelBlobKey: 'model-fresh.glb', mesh: unwrapped.meshRecord } });
  });

  it('R17 passes the dialog options to the engine', async () => {
    const h = harness();
    await runUnwrap('p1', OPTIONS, h.deps);
    expect(callsOf(h.raw.engine.ensureUvs)[0]?.[1]).toEqual(OPTIONS);
  });

  it('R17 the model file is written before the model is replaced, and the model is replaced once', async () => {
    const h = harness();
    await runUnwrap('p1', OPTIONS, h.deps);
    expect((h.raw.store.writeBlob as Mock).mock.invocationCallOrder[0]!).toBeLessThan((h.raw.store.replaceProjectModel as Mock).mock.invocationCallOrder[0]!);
    expect(h.raw.store.replaceProjectModel).toHaveBeenCalledTimes(1);
  });

  it('R17 reports progress in order, from 0 to 1', async () => {
    const h = harness();
    await runUnwrap('p1', OPTIONS, h.deps);
    expect(h.progress[0]).toBe(0);
    expect(h.progress[h.progress.length - 1]).toBe(1);
    expect([...h.progress].sort((a, b) => a - b)).toEqual(h.progress);
  });
});

describe('runUnwrap: failures leave the project as it was (generate R17)', () => {
  // The replace is the only thing that makes a new model count, so a project is unchanged exactly when it was never called.
  const noRecordSaved = (h: ReturnType<typeof harness>): void => expect(h.raw.store.replaceProjectModel).not.toHaveBeenCalled();

  it('R17 a project whose mesh already has UVs is refused and nothing is read, run or written', async () => {
    const withUvs = { ...project(), mesh: { ...project().mesh, uvSource: 'file' as const } };
    const h = harness({ store: { loadProject: vi.fn(async () => ({ ok: true as const, value: withUvs })) } });
    const result = await runUnwrap('p1', OPTIONS, h.deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'engine', retryable: false, message: 'This model already has UVs.' } });
    expect(h.raw.store.readBlob).not.toHaveBeenCalled();
    expect(h.raw.engine.ensureUvs).not.toHaveBeenCalled();
    expect(h.raw.store.writeBlob).not.toHaveBeenCalled();
    noRecordSaved(h);
  });

  it('R17 a missing project is a storage failure and nothing is written', async () => {
    const h = harness({ store: { loadProject: vi.fn(async () => ({ ok: false as const, error: { code: 'not-found' as const, message: 'gone' } })) } });
    const result = await runUnwrap('p1', OPTIONS, h.deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'storage-failed', message: 'gone' } });
    expect(h.raw.store.writeBlob).not.toHaveBeenCalled();
    noRecordSaved(h);
  });

  it('R17 a missing model file says so and nothing is written', async () => {
    const h = harness({ store: { readBlob: vi.fn(async () => null) } });
    const result = await runUnwrap('p1', OPTIONS, h.deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'storage-failed', message: 'The model file for this project is missing.' } });
    expect(h.raw.store.writeBlob).not.toHaveBeenCalled();
  });

  it.each([
    ['loadModel', 'model-invalid'],
    ['ensureUvs', 'model-invalid'],
    ['exportModelGlb', 'internal'],
  ] as const)('R17 a %s failure shows the engine message and writes nothing', async (step, code) => {
    const failing = vi.fn(async () => ({ ok: false as const, error: engineError(code) }));
    const h = harness({ engine: { [step]: failing } });
    const result = await runUnwrap('p1', OPTIONS, h.deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'engine', message: `engine ${code}`, details: 'why' } });
    expect(h.raw.store.writeBlob).not.toHaveBeenCalled();
    noRecordSaved(h);
  });

  it('R17 a model file that cannot be read is an error result, not a thrown rejection, and nothing is written', async () => {
    const unreadable = { arrayBuffer: async () => { throw new Error('read failed'); } } as unknown as Blob;
    const h = harness({ store: { readBlob: vi.fn(async () => unreadable) } });
    const result = await runUnwrap('p1', OPTIONS, h.deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'storage-failed', message: 'The model file for this project could not be read.' } });
    expect(h.raw.store.writeBlob).not.toHaveBeenCalled();
    noRecordSaved(h);
  });

  it('R17 an engine step that throws is an error result and writes nothing', async () => {
    const h = harness({ engine: { exportModelGlb: vi.fn(async () => { throw new Error('exporter crashed'); }) } });
    const result = await runUnwrap('p1', OPTIONS, h.deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'engine', message: 'UV generation failed unexpectedly.', details: 'exporter crashed' } });
    noRecordSaved(h);
  });

  it('R17 a model over the vertex limit keeps the engine message for the warning dialog', async () => {
    const tooBig = { ok: false as const, error: { code: 'model-invalid' as const, message: 'This model has more than 65,535 vertices.' } };
    const h = harness({ engine: { ensureUvs: vi.fn(async () => tooBig) } });
    const result = await runUnwrap('p1', OPTIONS, h.deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'engine', retryable: false, message: 'This model has more than 65,535 vertices.' } });
  });

  it('R17 a failing writeBlob returns the storage error and never replaces the model', async () => {
    const h = harness({ store: { writeBlob: vi.fn(async () => ({ ok: false as const, error: { code: 'quota-exceeded' as const, message: 'Storage is full.' } })) } });
    const result = await runUnwrap('p1', OPTIONS, h.deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'storage-failed', retryable: true, message: 'Storage is full.' } });
    noRecordSaved(h);
  });

  it('R17 a failing replaceProjectModel (for example a deleted project) returns the storage error', async () => {
    const h = harness({ store: { replaceProjectModel: vi.fn(async () => ({ ok: false as const, error: { code: 'storage-unavailable' as const, message: 'No storage.' } })) } });
    const result = await runUnwrap('p1', OPTIONS, h.deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'storage-failed', message: 'No storage.' } });
  });
});
