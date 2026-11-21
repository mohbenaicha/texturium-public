// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BakeResult } from '../../../../src/projection/engine';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { ProjectionToolbar } from '../../../../src/projection/mode/ui/ProjectionToolbar';
import { createFakeProjectionSession } from '../fakeProjectionSession';

afterEach(cleanup);

function setup(confirmBake: () => Promise<boolean>) {
  const session = createFakeProjectionSession({});
  const props = { closeOpenStroke: vi.fn(), onEdited: vi.fn(), onExit: vi.fn(async () => undefined), onBake: vi.fn<(result: BakeResult) => Promise<void>>(async () => undefined), onError: vi.fn(), onBusyChange: vi.fn<(busy: boolean) => void>() };
  render(<ProjectionToolbar session={session} store={createModeStore()} bakeSizePx={2048} confirmBake={confirmBake} {...props} />);
  return { session, props };
}

describe('ProjectionToolbar: confirm before the bake (mask-mode R13)', () => {
  it('mask-mode R13 a declined confirm starts no bake, hands nothing to the app and leaves the projection open', async () => {
    const confirmBake = vi.fn(async () => false);
    const { session, props } = setup(confirmBake);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Bake' })));
    expect(confirmBake).toHaveBeenCalledTimes(1);
    expect(session.callsTo('bake')).toHaveLength(0);
    expect(props.onBake).not.toHaveBeenCalled();
    expect(props.onBusyChange).not.toHaveBeenCalledWith(true);
  });

  it('mask-mode R13 an accepted confirm comes before the bake', async () => {
    let answer: (yes: boolean) => void = () => undefined;
    const confirmBake = vi.fn(() => new Promise<boolean>((resolve) => void (answer = resolve)));
    const { session } = setup(confirmBake);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Bake' })));
    expect(session.callsTo('bake')).toHaveLength(0);
    await act(async () => answer(true));
    expect(session.callsTo('bake')).toHaveLength(1);
  });
});
