import { describe, expect, it } from 'vitest';
import { describeViewportBusy } from '../../src/app/describeViewportBusy';
import type { UnwrapState } from '../../src/generation';

const idle: UnwrapState = { status: 'idle', fraction: 0, error: null };
const running = (fraction: number): UnwrapState => ({ status: 'running', fraction, error: null });

describe('describeViewportBusy', () => {
  it('viewport-layout R31 says nothing when nothing is happening', () => {
    expect(describeViewportBusy(false, idle)).toBeNull();
  });

  it('viewport-layout R31 says "Loading model" while the model is read', () => {
    expect(describeViewportBusy(true, idle)).toEqual({ label: 'Loading model' });
  });

  it('viewport-layout R31 says "Generating UVs" with the unwrap fraction while UVs are generated', () => {
    expect(describeViewportBusy(false, running(0.25))).toEqual({ label: 'Generating UVs', progress: 0.25 });
  });

  it('viewport-layout R31 the model being read comes before an unwrap', () => {
    expect(describeViewportBusy(true, running(0.5), null)).toEqual({ label: 'Loading model' });
  });

  it('viewport-layout R35 says "Projecting" with the engine fraction while a set is built', () => {
    expect(describeViewportBusy(false, idle, 0.4)).toEqual({ label: 'Projecting', progress: 0.4 });
  });

  it('viewport-layout R35 a fraction of 0 is kept so the bar moves without a value', () => {
    expect(describeViewportBusy(false, idle, 0)).toEqual({ label: 'Projecting', progress: 0 });
  });

  it('viewport-layout R35 the model being read and an unwrap come before projecting', () => {
    expect(describeViewportBusy(true, idle, 0.4)).toEqual({ label: 'Loading model' });
    expect(describeViewportBusy(false, running(0.5), 0.4)).toEqual({ label: 'Generating UVs', progress: 0.5 });
  });
});
