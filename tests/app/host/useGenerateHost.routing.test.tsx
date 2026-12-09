// @vitest-environment jsdom
// Every choice of channel and mode: the run Generate starts and the atlas the preview shows.
import { act, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { harness, PLAN, type Flow } from './generateHostHarness';

afterEach(cleanup);

const CHOICES: { channel: 'albedo' | 'metal-rough' | 'normal'; mode: 'standard' | 'custom'; flow: Flow; atlas: 'colour' | 'mask' }[] = [
  { channel: 'albedo', mode: 'standard', flow: 'albedo', atlas: 'colour' },
  { channel: 'albedo', mode: 'custom', flow: 'custom', atlas: 'colour' },
  { channel: 'metal-rough', mode: 'standard', flow: 'masks', atlas: 'mask' },
  { channel: 'metal-rough', mode: 'custom', flow: 'masksCustom', atlas: 'mask' },
  { channel: 'normal', mode: 'standard', flow: 'normal', atlas: 'colour' },
  { channel: 'normal', mode: 'custom', flow: 'normal', atlas: 'colour' },
];

describe.each(CHOICES)('useGenerateHost: channel $channel in $mode mode (generate R19, R38)', ({ channel, mode, flow, atlas }) => {
  const choose = (h: ReturnType<typeof harness>) => {
    act(() => h.panel.getState().setMode(mode)); // the mode first: Normal has no mode of its own and keeps the one chosen before
    act(() => h.panel.getState().setChannel(channel));
    if (mode === 'custom') act(() => h.panel.getState().confirmCustomPlan(PLAN));
  };

  it(`generate R19 normal-map R7 Generate starts the ${flow} run`, async () => {
    const h = harness();
    choose(h);
    expect((await h.starts('onGenerate')).flow).toBe(flow);
    expect(h.calls).toHaveLength(1);
  });

  it(`generate R38 mask-generation R23 the preview shows the ${atlas} atlas`, async () => {
    const h = harness();
    choose(h);
    await act(async () => {
      await h.hook.result.current.onPreviewAtlas();
    });
    expect(h.previewAtlas).toHaveBeenCalledTimes(atlas === 'colour' ? 1 : 0);
    expect(h.previewMaskAtlas).toHaveBeenCalledTimes(atlas === 'mask' ? 1 : 0);
  });
});
