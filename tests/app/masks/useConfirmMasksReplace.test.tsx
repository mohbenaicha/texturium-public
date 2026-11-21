// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { BaseMaterialTable, MaskRow } from '../../../src/materialMasks';
import { useConfirmMasksReplace } from '../../../src/app/masks/useConfirmMasksReplace';

afterEach(cleanup);

const table: BaseMaterialTable = [{ name: 'Steel', roughness: 0.4, metal: 1, rgb: [200, 200, 200] }];
const row = (patch: Partial<MaskRow> = {}): MaskRow => ({ label: 0, name: 'Wall', description: '', material: 'Steel', rough: 0.4, metal: 1, height: 0, top3: [], matchKind: 'embedding', defaultMaterial: 'Steel', ...patch }) as MaskRow;

function stateOf(feather: number, rows: MaskRow[]) {
  return { record: { core: { source: 'model', palette: [], feather, rows } } } as never;
}

function setup(state: ReturnType<typeof stateOf> | null) {
  const answers: boolean[] = [];
  function Probe(): React.JSX.Element {
    const prompt = useConfirmMasksReplace({ controller: { state: () => state }, loadTable: async () => table });
    return (
      <>
        <button type="button" onClick={() => void prompt.confirm().then((value) => answers.push(value))}>ask</button>
        {prompt.dialog}
      </>
    );
  }
  render(<Probe />);
  return answers;
}
const ask = async () => act(async () => void (await userEvent.click(screen.getByRole('button', { name: 'ask' }))));

describe('mask-mode R13 asking before masks are replaced', () => {
  it('mask-mode R13 no masks, or masks still as made, are replaced without asking', async () => {
    const none = setup(null);
    await ask();
    expect(none).toEqual([true]);
    cleanup();
    const untouched = setup(stateOf(1, [row()]));
    await ask();
    expect(untouched).toEqual([true]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('mask-mode R13 edited masks ask Replace the current material masks?, and Replace goes on', async () => {
    const answers = setup(stateOf(1, [row({ rough: 0.9 })]));
    await ask();
    expect(screen.getByRole('dialog', { name: 'Replace the current material masks?' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Replace' }));
    expect(answers).toEqual([true]);
  });

  it('mask-mode R13 a changed feather counts as an edit, and Cancel stops the bake', async () => {
    const answers = setup(stateOf(3, [row()]));
    await ask();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(answers).toEqual([false]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
