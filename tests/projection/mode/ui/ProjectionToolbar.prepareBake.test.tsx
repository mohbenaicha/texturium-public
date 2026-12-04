// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SetImages } from '../../../../src/projection/engine';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { ProjectionToolbar } from '../../../../src/projection/mode/ui/ProjectionToolbar';
import { createFakeProjectionSession } from '../fakeProjectionSession';

afterEach(cleanup);

function setup(prepareBake: () => Promise<{ images?: SetImages } | null>) {
  const session = createFakeProjectionSession({});
  const onBusyChange = vi.fn();
  render(
    <ProjectionToolbar session={session} store={createModeStore()} bakeSizePx={2048} closeOpenStroke={vi.fn()} onEdited={vi.fn()} onExit={vi.fn(async () => undefined)} onBake={vi.fn(async () => undefined)} onError={vi.fn()} onBusyChange={onBusyChange} prepareBake={prepareBake} />,
  );
  const bake = () => act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Bake' })); await new Promise((resolve) => setTimeout(resolve, 0)); });
  return { session, bake, onBusyChange };
}

const bakeArgs = (session: ReturnType<typeof createFakeProjectionSession>) => session.callsTo('bake').map((call) => call.args[0]);

describe('Bake with a step before it (upscale R5, R9, R10)', () => {
  it('TestR10_the_images_it_gives_are_baked', async () => {
    const images = { sizes: [], open: vi.fn() } as unknown as SetImages;
    const { session, bake } = setup(async () => ({ images }));
    await bake();
    expect(bakeArgs(session)).toMatchObject([{ sizePx: 2048, images }]);
  });

  it('TestR9_an_empty_answer_is_a_plain_bake', async () => {
    const { session, bake } = setup(async () => ({}));
    await bake();
    expect(bakeArgs(session)).toHaveLength(1);
    expect(bakeArgs(session)[0]).not.toHaveProperty('images');
  });

  it('TestR5_null_bakes_nothing_and_the_toolbar_is_usable_again', async () => {
    const { session, bake, onBusyChange } = setup(async () => null);
    await bake();
    expect(bakeArgs(session)).toEqual([]);
    expect(onBusyChange.mock.calls).toEqual([[true], [false]]);
    expect(screen.getByRole('button', { name: 'Bake' })).toHaveProperty('disabled', false);
  });
});
