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
    const result = await previewAtlas({ atlasSizePx: 2048, atlasRender: 'grey', tileBorder: false }, deps);
    expect(result).toEqual({ ok: true, value: png });
    expect(engine.chooseCameras).toHaveBeenCalledTimes(1);
    expect((engine.captureAtlas as Mock).mock.calls[0]?.[3]).toBe(2048);
  });

  it('R38 the grey render asks for the grey style, the wireframe render for the wireframe style and the viewport render for the viewport look', async () => {
    const grey = setup();
    await previewAtlas({ atlasSizePx: 1024, atlasRender: 'grey', tileBorder: false }, grey.deps);
    expect((grey.engine.captureAtlas as Mock).mock.calls[0]?.[5]).toEqual({ style: { kind: 'grey' }, viewMarks: true });
    const wireframe = setup();
    await previewAtlas({ atlasSizePx: 1024, atlasRender: 'wireframe', tileBorder: false }, wireframe.deps);
    expect((wireframe.engine.captureAtlas as Mock).mock.calls[0]?.[5]).toEqual({ style: { kind: 'wireframe' }, viewMarks: true });
    const viewport = setup();
    await previewAtlas({ atlasSizePx: 1024, atlasRender: 'viewport', tileBorder: false }, viewport.deps);
    expect((viewport.engine.captureAtlas as Mock).mock.calls[0]?.[5]).toEqual({ style: { kind: 'look', look }, viewMarks: true });
  });

  it('R37 the depth and depth + wireframe renders ask the engine for the style of the same name and take no look', async () => {
    const depth = setup();
    await previewAtlas({ atlasSizePx: 1024, atlasRender: 'depth', tileBorder: false }, depth.deps);
    expect((depth.engine.captureAtlas as Mock).mock.calls[0]?.[5]).toEqual({ style: { kind: 'depth' }, viewMarks: true });
    const both = setup();
    await previewAtlas({ atlasSizePx: 1024, atlasRender: 'depth-wireframe', tileBorder: false }, both.deps);
    expect((both.engine.captureAtlas as Mock).mock.calls[0]?.[5]).toEqual({ style: { kind: 'depth-wireframe' }, viewMarks: true });
    expect(both.deps.snapshotLook).not.toHaveBeenCalled();
  });

  it('R37 the outlines render asks the engine for the outlines style and takes no look', async () => {
    const outlines = setup();
    await previewAtlas({ atlasSizePx: 1024, atlasRender: 'outlines', tileBorder: false }, outlines.deps);
    expect((outlines.engine.captureAtlas as Mock).mock.calls[0]?.[5]).toEqual({ style: { kind: 'outlines' }, viewMarks: true });
    expect(outlines.deps.snapshotLook).not.toHaveBeenCalled();
  });

  it('R40 the tile border is asked of the engine with every render when it is on, and left out when it is off', async () => {
    for (const [atlasRender, expected] of [['grey', { style: { kind: 'grey' } }], ['wireframe', { style: { kind: 'wireframe' } }], ['viewport', { style: { kind: 'look', look } }]] as const) {
      const on = setup();
      await previewAtlas({ atlasSizePx: 1024, atlasRender, tileBorder: true }, on.deps);
      expect((on.engine.captureAtlas as Mock).mock.calls[0]?.[5]).toEqual({ ...expected, tileBorder: true, viewMarks: true });
      const off = setup();
      await previewAtlas({ atlasSizePx: 1024, atlasRender, tileBorder: false }, off.deps);
      expect((off.engine.captureAtlas as Mock).mock.calls[0]?.[5]).toEqual({ ...expected, viewMarks: true });
    }
  });

  it('R38 a failure in choosing the cameras or in the capture is returned as the message of the engine error', async () => {
    const choosing = setup({ chooseCameras: vi.fn(() => ({ ok: false as const, error: engineError('no cameras')})) });
    expect(await previewAtlas({ atlasSizePx: 1024, atlasRender: 'grey', tileBorder: false }, choosing.deps)).toEqual({ ok: false, error: 'no cameras' });
    const capturing = setup({ captureAtlas: vi.fn(async () => ({ ok: false as const, error: engineError('context lost') })) });
    expect(await previewAtlas({ atlasSizePx: 1024, atlasRender: 'grey', tileBorder: false }, capturing.deps)).toEqual({ ok: false, error: 'context lost' });
  });
});
