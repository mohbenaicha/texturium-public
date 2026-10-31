import { describe, expect, it, vi, type Mock } from 'vitest';
import { previewAtlas, type PreviewAtlasDeps } from '../../src/app/previewAtlas';
import type { CapturedAtlas, EngineError } from '../../src/projection/engine';

const png = new Blob(['atlas-bytes'], { type: 'image/png' });
const captured = { png, atlas: { sizePx: 1024 }, cameras: [] } as unknown as CapturedAtlas;
const selection = { selection: {}, cameras: [], curve: [], diagnostics: {} };
const look = { scene: {}, enter: () => () => undefined };

function setup(patch: Partial<PreviewAtlasDeps['engine']> = {}) {
  const engine = {
    chooseCameras: vi.fn(() => ({ ok: true as const, value: selection })),
    captureAtlas: vi.fn(async () => ({ ok: true as const, value: captured })),
    ...patch,
  };
  const deps = { renderer: {}, model: {}, engine, snapshotLook: vi.fn(() => look), signal: new AbortController().signal } as unknown as PreviewAtlasDeps;
  return { deps, engine };
}
const engineError = (message: string): EngineError => ({ code: 'internal', message });

describe('previewAtlas', () => {
  it('R38 picks the cameras and captures at the atlas size, like a run, and returns the PNG', async () => {
    const { deps, engine } = setup();
    const result = await previewAtlas({ atlasSizePx: 2048, atlasRender: 'grey' }, deps);
    expect(result).toEqual({ ok: true, value: png });
    expect(engine.chooseCameras).toHaveBeenCalledTimes(1);
    expect((engine.captureAtlas as Mock).mock.calls[0]?.[3]).toBe(2048);
  });

  it('R38 the grey render is captured with no option, the wireframe render with the wireframe and the viewport render with the viewport look', async () => {
    const grey = setup();
    await previewAtlas({ atlasSizePx: 1024, atlasRender: 'grey' }, grey.deps);
    expect((grey.engine.captureAtlas as Mock).mock.calls[0]?.[5]).toEqual({});
    const wireframe = setup();
    await previewAtlas({ atlasSizePx: 1024, atlasRender: 'wireframe' }, wireframe.deps);
    expect((wireframe.engine.captureAtlas as Mock).mock.calls[0]?.[5]).toEqual({ wireframe: true });
    const viewport = setup();
    await previewAtlas({ atlasSizePx: 1024, atlasRender: 'viewport' }, viewport.deps);
    expect((viewport.engine.captureAtlas as Mock).mock.calls[0]?.[5]).toEqual({ look });
  });

  it('R38 a failure in choosing the cameras or in the capture is returned as the message of the engine error', async () => {
    const choosing = setup({ chooseCameras: vi.fn(() => ({ ok: false as const, error: engineError('no cameras')})) });
    expect(await previewAtlas({ atlasSizePx: 1024, atlasRender: 'grey' }, choosing.deps)).toEqual({ ok: false, error: 'no cameras' });
    const capturing = setup({ captureAtlas: vi.fn(async () => ({ ok: false as const, error: engineError('context lost') })) });
    expect(await previewAtlas({ atlasSizePx: 1024, atlasRender: 'grey' }, capturing.deps)).toEqual({ ok: false, error: 'context lost' });
  });
});
