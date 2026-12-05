// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BakeResult, SetImages }from '../../../../src/projection/engine';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { ProjectionToolbar } from '../../../../src/projection/mode/ui/ProjectionToolbar';
import { createFakeProjectionSession } from '../fakeProjectionSession';

afterEach(cleanup);

// A promise the test settles by hand, to look at the page while a step is still running.
function held<T>(): { promise: Promise<T>; settle: (value: T) => void } {
  let settle: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
}

function setup(confirmBake?: () => Promise<boolean>) {
  const session = createFakeProjectionSession({});
  const prepared = held<{ images?: SetImages } | null>();
  const painted = held<void>();
  const stored = held<void>();
  render(
    <ProjectionToolbar session={session} store={createModeStore()} bakeSizePx={2048} closeOpenStroke={vi.fn()} onEdited={vi.fn()} onExit={vi.fn(async () => undefined)} onBake={vi.fn(() => stored.promise)} onError={vi.fn()} prepareBake={() => prepared.promise} waitForPaint={() => painted.promise} {...(confirmBake === undefined ? {} : { confirmBake })} />,
  );
  const step = (run: () => void) => act(async () => { run(); await new Promise((resolve) => setTimeout(resolve, 0)); });
  const click = () => step(() => fireEvent.click(screen.getByRole('button', { name: 'Bake' })));
  const overlay = () => screen.queryByRole('status', { name: 'Baking' });
  return { session, prepared, painted, stored, step, click, overlay };
}

describe('Bake shows the loading overlay (mode R29)', () => {
  it('TestR29_the_overlay_waits_for_the_step_before_the_bake_and_is_painted_before_the_engine_starts', async () => {
    const { session, prepared, painted, stored, step, click, overlay } = setup();
    await click();
    expect(overlay()).toBeNull();
    await step(() => prepared.settle({}));
    expect(overlay()).not.toBeNull();
    expect(session.callsTo('bake')).toHaveLength(0);
    await step(() => painted.settle());
    expect(session.callsTo('bake')).toHaveLength(1);
    await step(() => session.finishBake({ ok: true, value: { sizePx: 2048 } as BakeResult }));
    expect(overlay()).not.toBeNull(); // the app is still saving
    await step(() => stored.settle());
    expect(overlay()).toBeNull();
  });

  it('TestR29_the_overlay_shows_the_engines_fraction', async () => {
    const { session, prepared, painted, step, click, overlay } = setup();
    await click();
    await step(() => prepared.settle({}));
    await step(() => painted.settle());
    await step(() => session.emit('progress', { phase: 'Baking', fraction: 0.4 }));
    expect(overlay()?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('40');
  });

  it('TestR29_no_overlay_while_the_confirm_question_is_open', async () => {
    const { prepared, step, click, overlay } = setup(() => new Promise<boolean>(() => undefined));
    await click();
    await step(() => prepared.settle({}));
    expect(overlay()).toBeNull();
  });

  it('TestR29_no_bake_means_no_overlay', async () => {
    const { prepared, step, click, overlay } = setup();
    await click();
    await step(() => prepared.settle(null));
    expect(overlay()).toBeNull();
  });

  it('TestR29_a_failed_bake_removes_the_overlay', async () => {
    const { session, prepared, painted, step, click, overlay } = setup();
    session.failNext('bake', { code: 'internal', message: 'no' });
    await click();
    await step(() => prepared.settle({}));
    await step(() => painted.settle());
    expect(overlay()).toBeNull();
  });

  it('TestR29_the_toolbar_has_no_status_line_for_a_bake', () => {
    const { session } = setup();
    act(() => session.setSnapshot({ phase: 'baking' }));
    expect(screen.queryByTestId('projection-progress')).toBeNull();
  });
});
