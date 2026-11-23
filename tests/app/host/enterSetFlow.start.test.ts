import { BufferGeometry, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { runEnterSet, type EnterSetDeps } from '../../../src/app/host/enterSetFlow';
import type { LoadedModel } from '../../../src/projection/engine';
import { sampleNewMaskSet, sampleNewSet } from '../../projects/store/storeFixtures';

const MODEL: LoadedModel = { geometry: new BufferGeometry(), meshRecord: { id: 'm', name: 'm', vertexCount: 1, triangleCount: 1, uvSource: 'file' }, bounds: { center: new Vector3(), radius: 1 } };
const START = { width: 2, height: 2, data: new Uint8ClampedArray(16).fill(9) };

function harness(set: unknown, readAlbedoStart: () => Promise<unknown> = async () => START) {
  const session = { dispose: vi.fn(), setStart: vi.fn() };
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
