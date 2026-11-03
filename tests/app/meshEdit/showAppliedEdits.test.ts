import { BufferGeometry } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { showAppliedEdits } from '../../../src/app/meshEdit/showAppliedEdits';
import type { EditSession } from '../../../src/meshEdit/view/editCommands';

vi.mock('../../../src/meshEdit/view/committedGeometry', () => ({
  committedGeometry: vi.fn(() => [{ ordinal: 0, full: new BufferGeometry(), hidden: undefined }]),
}));

const session = { meshes: () => [] } as unknown as EditSession;

function setup(replaced: boolean | Error = true) {
  const calls: string[] = [];
  const closeMode = vi.fn(() => void calls.push('close'));
  const replaceModelGeometry = vi.fn(() => {
    calls.push('replace');
    if (replaced instanceof Error) throw replaced;
    return replaced;
  });
  const run = () => showAppliedEdits({ session, closeMode, viewport: { replaceModelGeometry } });
  return { calls, closeMode, replaceModelGeometry, run };
}

describe('showAppliedEdits (mesh edit R25: the viewport takes over the applied edits)', () => {
  it('mesh edit R25 the mode closes, then the edited geometry goes into the viewport, in one synchronous step', () => {
    const { calls, replaceModelGeometry, run } = setup(true);
    expect(run()).toBe(true);
    expect(calls).toEqual(['close', 'replace']);
    expect(replaceModelGeometry).toHaveBeenCalledWith([expect.objectContaining({ ordinal: 0 })]);
  });

  it('mesh edit R25 false when the viewport cannot swap, so the caller loads the stored file', () => {
    expect(setup(false).run()).toBe(false);
  });

  it('mesh edit R25 false when the swap throws; the mode is closed all the same', () => {
    const { closeMode, run } = setup(new Error('boom'));
    expect(run()).toBe(false);
    expect(closeMode).toHaveBeenCalledTimes(1);
  });
});
