import { BufferGeometry, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { runGenerateUvAction, type GenerateUvActionDeps } from '../../src/app/generateUvAction';
import type { RunError } from '../../src/generation';
import type { LoadedModel, UnwrapOptions } from '../../src/projection/engine';
import type { ProjectRecord } from '../../src/projects/records/projectRecords';
import { sampleProjectRecord } from '../projects/projectFixtures';

const OPTIONS: UnwrapOptions = { resolution: 1024, paddingTexels: 5 };
const SAVED_BUT_NOT_SHOWN: RunError = { category: 'engine', retryable: false, message: 'The UVs were saved, but the model could not be shown. Reopen the project.' };

const loaded: LoadedModel = {
  geometry: new BufferGeometry(),
  meshRecord: { id: 'mesh-1', name: 'plate', vertexCount: 10, triangleCount: 4, uvSource: 'none' },
  bounds: { center: new Vector3(), radius: 1 },
};
const unwrapped: LoadedModel = {
  geometry: new BufferGeometry(),
  meshRecord: { id: 'mesh-1', name: 'plate', vertexCount: 14, triangleCount: 4, uvSource: 'generated' },
  bounds: { center: new Vector3(), radius: 1 },
};
const noUvProject = (): ProjectRecord => {
  const base = sampleProjectRecord();
  return { ...base, mesh: { ...base.mesh, uvSource: 'none' } };
};

function harness(patch: { store?: Partial<GenerateUvActionDeps['store']>; showModel?: GenerateUvActionDeps['showModel']; isActiveProject?: () => boolean } = {}) {
  const calls: string[] = [];
  const note = (name: string) => vi.fn((...args: unknown[]) => void calls.push(args.length > 0 ? `${name}:${JSON.stringify(args)}` : name));
  const panel = { beginUnwrap: note('begin'), setUnwrapProgress: note('progress'), failUnwrap: note('fail'), clearUnwrap: note('clear'), setSceneState: note('scene') };
  const showModel = patch.showModel ?? vi.fn<GenerateUvActionDeps['showModel']>(async () => void calls.push('show'));
  let stored = noUvProject(); // behaves like the real store: the replace changes what loadProject returns
  const deps = {
    store: {
      loadProject: vi.fn(async () => ({ ok: true as const, value: stored })),
      readBlob: vi.fn(async () => new Blob(['model-bytes'])),
      writeBlob: vi.fn(async () => ({ ok: true as const, value: undefined })),
      replaceProjectModel: vi.fn(async (_id: string, model: { modelBlobKey: string; mesh: ProjectRecord['mesh'] }) => {
        stored = { ...stored, ...model };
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
      exportModelGlb: vi.fn(async () => ({ ok: true as const, value: new ArrayBuffer(4) })),
    },
    newId: () => 'fresh',
    panel,
    showModel,
    isActiveProject: patch.isActiveProject ?? (() => true),
  } as unknown as GenerateUvActionDeps;
  return { deps, panel, calls, showModel };
}

describe('runGenerateUvAction (generate R17)', () => {
  it('R17 success runs in order: begin, progress, scene has UVs, show the model, clear', async () => {
    const h = harness();
    await runGenerateUvAction('p1', OPTIONS, h.deps);
    const names = h.calls.map((call) => call.split(':')[0]);
    expect(names[0]).toBe('begin');
    expect(names.slice(-3)).toEqual(['scene', 'show', 'clear']);
    expect(names.slice(1, -3).every((name) => name === 'progress')).toBe(true);
    expect(h.calls.find((call) => call.startsWith('scene'))).toBe('scene:[{"hasModel":true,"hasUvs":true}]');
  });

  it('R17 unwrap progress goes to the panel', async () => {
    const h = harness();
    await runGenerateUvAction('p1', OPTIONS, h.deps);
    const fractions = h.panel.setUnwrapProgress.mock.calls.map((args) => args[0] as number);
    expect(fractions.some((fraction) => fraction > 0 && fraction < 1)).toBe(true);
    expect(fractions[fractions.length - 1]).toBe(1);
  });

  it('R17 shows the record the store now holds', async () => {
    const h = harness();
    await runGenerateUvAction('p1', OPTIONS, h.deps);
    expect(h.showModel).toHaveBeenCalledTimes(1);
    expect(vi.mocked(h.showModel).mock.calls[0]?.[0]).toMatchObject({ modelBlobKey: 'model-fresh.glb', mesh: unwrapped.meshRecord });
  });

  it('R17 a failed unwrap is reported with its error, hasUvs is not set and nothing is shown', async () => {
    const h = harness({ store: { loadProject: vi.fn(async () => ({ ok: false as const, error: { code: 'not-found' as const, message: 'gone' } })) } });
    await runGenerateUvAction('p1', OPTIONS, h.deps);
    expect(h.panel.failUnwrap).toHaveBeenCalledWith(expect.objectContaining({ category: 'storage-failed', message: 'gone' }));
    expect(h.panel.setSceneState).not.toHaveBeenCalled();
    expect(h.panel.clearUnwrap).not.toHaveBeenCalled();
    expect(h.showModel).not.toHaveBeenCalled();
  });

  it('R17 if the user has moved to another project when the unwrap finishes, the panel and the viewport are left alone', async () => {
    let active = true;
    const h = harness({ isActiveProject: () => active, store: { writeBlob: vi.fn(async () => { active = false; return { ok: true as const, value: undefined }; }) } });
    await runGenerateUvAction('p1', OPTIONS, h.deps);
    expect(h.panel.setSceneState).not.toHaveBeenCalled();
    expect(h.panel.failUnwrap).not.toHaveBeenCalled();
    expect(h.panel.clearUnwrap).not.toHaveBeenCalled();
    expect(h.showModel).not.toHaveBeenCalled();
  });

  it('R17 progress from an unwrap of a project that is no longer open is not shown', async () => {
    const h = harness({ isActiveProject: () => false });
    await runGenerateUvAction('p1', OPTIONS, h.deps);
    expect(h.panel.setUnwrapProgress).not.toHaveBeenCalled();
  });

  it('R17 a failure for a project that is no longer open is not shown either', async () => {
    const h = harness({ isActiveProject: () => false, store: { loadProject: vi.fn(async () => ({ ok: false as const, error: { code: 'not-found' as const, message: 'gone' } })) } });
    await runGenerateUvAction('p1', OPTIONS, h.deps);
    expect(h.panel.failUnwrap).not.toHaveBeenCalled();
  });

  it('R17 a model that could not be shown is reported as saved, and hasUvs stays true', async () => {
    const h = harness({ showModel: vi.fn(async () => { throw new Error('webgl lost'); }) });
    await runGenerateUvAction('p1', OPTIONS, h.deps);
    expect(h.panel.setSceneState).toHaveBeenCalledWith({ hasModel: true, hasUvs: true });
    expect(h.panel.failUnwrap).toHaveBeenCalledWith(SAVED_BUT_NOT_SHOWN);
    expect(h.panel.clearUnwrap).not.toHaveBeenCalled();
  });
});
