import { BufferGeometry, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { runEnterSet, type EnterSetDeps } from '../../../src/app/host/enterSetFlow';
import type { LoadedModel } from '../../../src/projection/engine';
import type { SavedSetRecord } from '../../../src/projects/records/savedSetRecord';
import { sampleNewMaskSet, sampleNewSet } from '../../projects/store/storeFixtures';

const MODEL: LoadedModel = { geometry: new BufferGeometry(), meshRecord: { id: 'm', name: 'm', vertexCount: 1, triangleCount: 1, uvSource: 'file' }, bounds: { center: new Vector3(), radius: 1 } };
const START = { width: 2, height: 2, data: new Uint8ClampedArray(16).fill(9) };

function harness(set: unknown, readAlbedoStart: () => Promise<unknown> = async () => START) {
  const session = { dispose: vi.fn(), setStart: vi.fn(), setExistingLabels: vi.fn() };
  const raw = {
    store: {
      loadSet: vi.fn(async () => ({ ok: true as const, value: set })),
      readBlob: vi.fn(async () => new Blob(['png'])),
      loadBrushTiles: vi.fn(async () => ({ ok: true as const, value: [] })),
      loadProject: vi.fn(async () => ({ ok: false as const, error: { code: 'not-found', message: 'x' } })),
    },
    engine: { createSession: vi.fn(async () => ({ ok: true as const, value: session })) },
    decodeImage: vi.fn(async () => ({ close: vi.fn() })),
    waitForPaint: vi.fn(async () => undefined),
    readAlbedoStart: vi.fn(readAlbedoStart),
  };
  return { raw, session, deps: { ...raw, renderer: { capabilities: { maxTextureSize: 4096 } }, model: MODEL } as unknown as EnterSetDeps };
}

describe('runEnterSet hands an albedo set its start image (engine R56, textures R24)', () => {
  it('engine R56 an albedo set gets the albedo in force as the resident start, after the session exists', async () => {
    const h = harness({ ...sampleNewSet('set-1'), schemaVersion: 3, projectId: 'p1' });
    const result = await runEnterSet('p1', 'set-1', h.deps);
    expect(result.ok).toBe(true);
    expect(h.raw.readAlbedoStart).toHaveBeenCalledTimes(1);
    expect(h.raw.readAlbedoStart).toHaveBeenCalledWith(2048); // the set's atlas (2048), within the renderer's limit (4096)
    expect(h.session.setStart).toHaveBeenCalledWith(START);
  });

  it('engine R56 the start is asked for at the bake size: never more than the renderer holds', async () => {
    const h = harness({ ...sampleNewSet('set-1'), schemaVersion: 3, projectId: 'p1' });
    (h.deps.renderer as { capabilities: { maxTextureSize: number } }).capabilities.maxTextureSize = 1024;
    await runEnterSet('p1', 'set-1', h.deps);
    expect(h.raw.readAlbedoStart).toHaveBeenCalledWith(1024);
  });

  it('engine R56 with no albedo in force the start is null (the bake starts opaque black)', async () => {
    const h = harness({ ...sampleNewSet('set-1'), schemaVersion: 3, projectId: 'p1' }, async () => null);
    await runEnterSet('p1', 'set-1', h.deps);
    expect(h.session.setStart).toHaveBeenCalledWith(null);
  });

  it('engine R56 a start that cannot be read does not stop the set from opening: the start is null', async () => {
    const h = harness({ ...sampleNewSet('set-1'), schemaVersion: 3, projectId: 'p1' }, async () => { throw new Error('bad image'); });
    const result = await runEnterSet('p1', 'set-1', h.deps);
    expect(result.ok).toBe(true);
    expect(h.session.setStart).toHaveBeenCalledWith(null);
  });

  it('engine R56 a mask set takes no start image (its start maps are read at the bake, mask-mode R11)', async () => {
    const h = harness({ ...sampleNewMaskSet('set-1'), schemaVersion: 3, projectId: 'p1' });
    await runEnterSet('p1', 'set-1', h.deps);
    expect(h.raw.readAlbedoStart).not.toHaveBeenCalled();
    expect(h.session.setStart).not.toHaveBeenCalled();
  });
});

const albedoSet = (): SavedSetRecord => ({ ...sampleNewSet('set-1'), schemaVersion: 3, projectId: 'p1' });
const maskSet = (): SavedSetRecord => ({ ...sampleNewMaskSet('set-1'), schemaVersion: 3, projectId: 'p1' });
const LABELS = { labels: new Uint8Array([0, 255, 255, 0]), palette: [{ label: 0, hex: '#e6194b' }] };

describe('what a set is handed after it opens, by set kind (engine R56, R57)', () => {
  const withLabels = (set: SavedSetRecord, readExistingLabels?: () => Promise<unknown>) => {
    const h = harness(set);
    if (readExistingLabels !== undefined) (h.deps as { readExistingLabels?: unknown }).readExistingLabels = vi.fn(readExistingLabels);
    return h;
  };

  it('engine R57 a mask set gets the existing labels the reader gives, once, after the session exists', async () => {
    const h = withLabels(maskSet(), async () => LABELS);
    expect((await runEnterSet('p1', 'set-1', h.deps)).ok).toBe(true);
    expect(h.session.setExistingLabels.mock.calls).toEqual([[LABELS]]);
    expect(h.raw.engine.createSession.mock.invocationCallOrder[0]!).toBeLessThan(h.session.setExistingLabels.mock.invocationCallOrder[0]!);
  });

  it('engine R57 a mask set with no existing masks (the reader gives null) is not told anything', async () => {
    const h = withLabels(maskSet(), async () => null);
    expect((await runEnterSet('p1', 'set-1', h.deps)).ok).toBe(true);
    expect(h.session.setExistingLabels).not.toHaveBeenCalled();
  });

  it('engine R57 a mask set opens with no labels reader, with one that fails, and with a session that refuses to take them by throwing', async () => {
    const noReader = withLabels(maskSet());
    expect((await runEnterSet('p1', 'set-1', noReader.deps)).ok).toBe(true);
    expect(noReader.session.setExistingLabels).not.toHaveBeenCalled();

    const failing = withLabels(maskSet(), async () => { throw new Error('bad labels'); });
    expect((await runEnterSet('p1', 'set-1', failing.deps)).ok).toBe(true);
    expect(failing.session.setExistingLabels).not.toHaveBeenCalled();

    const throwing = withLabels(maskSet(), async () => LABELS);
    throwing.session.setExistingLabels.mockImplementation(() => { throw new Error('no'); });
    expect((await runEnterSet('p1', 'set-1', throwing.deps)).ok).toBe(true);
    expect(throwing.session.dispose).not.toHaveBeenCalled();
  });

  it('engine R57 an albedo set never reads or takes existing labels', async () => {
    const h = withLabels(albedoSet(), async () => LABELS);
    await runEnterSet('p1', 'set-1', h.deps);
    expect(h.deps.readExistingLabels).not.toHaveBeenCalled();
    expect(h.session.setExistingLabels).not.toHaveBeenCalled();
    expect(h.session.setStart).toHaveBeenCalledTimes(1);
  });

  it('engine R56 with no start reader an albedo set keeps its start unset', async () => {
    const h = harness(albedoSet());
    delete (h.deps as { readAlbedoStart?: unknown }).readAlbedoStart;
    expect((await runEnterSet('p1', 'set-1', h.deps)).ok).toBe(true);
    expect(h.session.setStart).not.toHaveBeenCalled();
  });

  it('engine R56 a session that throws on taking the start still opens', async () => {
    const h = harness(albedoSet());
    h.session.setStart.mockImplementation(() => { throw new Error('no'); });
    expect((await runEnterSet('p1', 'set-1', h.deps)).ok).toBe(true);
    expect(h.session.dispose).not.toHaveBeenCalled();
  });

  it('engine R56 a session that is refused is handed nothing', async () => {
    const h = harness(albedoSet());
    h.raw.engine.createSession.mockResolvedValue({ ok: false, error: { code: 'internal', message: 'no' } } as never);
    expect((await runEnterSet('p1', 'set-1', h.deps)).ok).toBe(false);
    expect(h.raw.readAlbedoStart).not.toHaveBeenCalled();
    expect(h.session.setStart).not.toHaveBeenCalled();
  });
});
