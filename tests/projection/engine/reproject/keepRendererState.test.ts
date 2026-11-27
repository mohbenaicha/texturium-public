import { WebGLRenderTarget } from 'three';
import { describe, expect, it } from 'vitest';
import { keepRendererState } from '../../../../src/projection/engine/reproject/keepRendererState';
import { CALLER_STATE, createRecordingRenderer } from '../recordingRenderer';

describe('keepRendererState', () => {
  const change = (recorder: ReturnType<typeof createRecordingRenderer>): void => {
    const other: WebGLRenderTarget = new WebGLRenderTarget(1, 1);
    recorder.renderer.setRenderTarget(other);
    recorder.renderer.setClearColor(0xffffff, 1);
    recorder.renderer.autoClear = true;
  };

  it('engine R30 returns what draw returns and puts the target, clear colour, clear alpha and autoClear back', () => {
    const recorder = createRecordingRenderer();
    const result = keepRendererState(recorder.renderer, () => {
      change(recorder);
      return 42;
    });
    expect(result).toBe(42);
    expect(recorder.state()).toEqual(CALLER_STATE);
  });

  it('engine R30 puts them back when draw throws, and passes the error on', () => {
    const recorder = createRecordingRenderer();
    expect(() =>
      keepRendererState(recorder.renderer, () => {
        change(recorder);
        throw new Error('lost');
      }),
    ).toThrow('lost');
    expect(recorder.state()).toEqual(CALLER_STATE);
  });

  it('engine R30 only restores: it sets nothing up and clears nothing', () => {
    const recorder = createRecordingRenderer({ autoClear: true });
    keepRendererState(recorder.renderer, () => recorder.calls.push(`draw autoClear=${recorder.renderer.autoClear}`));
    expect(recorder.calls).toEqual(['draw autoClear=true', 'target caller', 'clearColor #123456 0.25']);
  });
});
