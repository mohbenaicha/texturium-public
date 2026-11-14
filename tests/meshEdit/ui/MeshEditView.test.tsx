// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMeshEditStore } from '../../../src/meshEdit/meshEditStore';
import { MeshEditView } from '../../../src/meshEdit/ui/MeshEditView';
import type { RunningMeshEdit } from '../../../src/meshEdit/view/startMeshEdit';
import { describeTooltipOf } from '../../support/tooltipDescription';

afterEach(cleanup);

function setup(overrides: { canRestore?: boolean } = {}) {
  const store = createMeshEditStore();
  const session = { hide: vi.fn(), showAll: vi.fn(), undo: vi.fn(), redo: vi.fn(), selection: () => new Set<number>([1]) };
  const edit = { session, merge: vi.fn(), setTool: vi.fn(), setGizmo: vi.fn(), dispose: vi.fn() } as unknown as RunningMeshEdit;
  const onApply = vi.fn(async () => true);
  const onCancel = vi.fn();
  const onRestore = vi.fn(async () => true);
  const view = render(
    <MeshEditView
      edit={edit}
      store={store}
      canRestore={overrides.canRestore ?? true}
      working={false}
      onApply={onApply}
      onCancel={onCancel}
      onRestore={onRestore}
      leavePrompt={false}
      onLeaveChoice={() => undefined}
    />,
  );
  return { store, edit, session, onApply, onCancel, onRestore, view };
}

const toolbar = () => screen.getByRole('toolbar', { name: 'Mesh edit tools' });

describe('R3 the toolbar holds icon buttons only', () => {
  it('R3 every control is a button with a name and no visible text, and there is no Apply button', () => {
    setup();
    const buttons = within(toolbar()).getAllByRole('button');
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Box select',
      'Lasso select',
      'Move',
      'Rotate',
      'Scale',
      'Hide',
      'Show all',
      'Merge by distance',
      'Undo',
      'Redo',
      'Restore original',
      'Cancel',
    ]);
    for (const button of buttons) {
      expect(button.textContent, button.getAttribute('aria-label') ?? '').toBe('');
      expect(button.querySelector('svg'), button.getAttribute('aria-label') ?? '').not.toBeNull();
    }
    expect(within(toolbar()).queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
  });

  it('R3 the selection tool and the gizmo mode are toggles that report which one is on and change it on click', async () => {
    const { store, edit } = setup();
    expect(screen.getByRole('button', { name: 'Box select' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Lasso select' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Move' }).getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(screen.getByRole('button', { name: 'Lasso select' }));
    expect(edit.setTool).toHaveBeenCalledWith('lasso');
    await userEvent.click(screen.getByRole('button', { name: 'Scale' }));
    expect(edit.setGizmo).toHaveBeenCalledWith('scale');
    act(() => store.getState().setGizmo('scale'));
    expect(screen.getByRole('button', { name: 'Scale' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('R3 Hide needs a selection, Undo and Redo follow the history, Restore original needs an original and says why when it is off', () => {
    const { store } = setup({ canRestore: false });
    expect((screen.getByRole('button', { name: 'Hide' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(true);
    const restore = screen.getByRole('button', { name: 'Restore original' }) as HTMLButtonElement;
    expect(restore.disabled).toBe(true);
    expect(describeTooltipOf(restore)).toContain('This model has not been edited.');
    act(() => store.getState().setCounts({ selected: 2, canUndo: true, canRedo: true, hasChanges: true }));
    expect((screen.getByRole('button', { name: 'Hide' }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: 'Redo' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('R3 the buttons act: Hide hides the selection, Show all, Undo, Redo, Cancel (with no changes it closes at once)', async () => {
    const { store, session, onCancel } = setup();
    act(() => store.getState().setCounts({ selected: 1, canUndo: true, canRedo: true, hasChanges: false }));
    await userEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(session.hide).toHaveBeenCalledWith([1]);
    await userEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(session.showAll).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(session.undo).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(session.redo).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });

  it('R3 the hint and the merge report sit above the toolbar in one stack, so the toolbar never covers them', () => {
    const { store, view } = setup();
    act(() => store.getState().setNotice({ kind: 'info', text: 'Welded 3 vertices.' }));
    const stack = view.container.querySelector('.mesh-bottom')!;
    expect(stack).not.toBeNull();
    const children = [...stack.children];
    expect(children[children.length - 1]).toBe(toolbar());
    expect(stack.contains(screen.getByRole('status'))).toBe(true);
    expect(screen.getByRole('status').textContent).toBe('Welded 3 vertices.');
    expect(children.indexOf(screen.getByRole('status').closest('.mesh-status')!)).toBeLessThan(children.indexOf(toolbar()));
  });
});

describe('R19 Merge by distance opens a panel with a field and an apply button', () => {
  it('R19 the panel is closed until the Merge by distance button is clicked, and then holds the field with 0.001 and an apply button', async () => {
    setup();
    expect(screen.queryByRole('textbox', { name: 'Merge distance' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Merge by distance' }));
    expect((screen.getByRole('textbox', { name: 'Merge distance' }) as HTMLInputElement).value).toBe('0.001');
    expect(screen.getByRole('button', { name: 'Apply merge' }).textContent).toBe('');
  });

  it('R19 the apply button merges with the typed distance and the panel closes', async () => {
    const { edit } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Merge by distance' }));
    const field = screen.getByRole('textbox', { name: 'Merge distance' });
    await userEvent.clear(field);
    await userEvent.type(field, '0.25');
    await userEvent.click(screen.getByRole('button', { name: 'Apply merge' }));
    expect(edit.merge).toHaveBeenCalledWith(0.25);
    expect(screen.queryByRole('textbox', { name: 'Merge distance' })).toBeNull();
  });

  it('R19 Enter in the field applies the merge', async () => {
    const { edit } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Merge by distance' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Merge distance' }), '{Enter}');
    expect(edit.merge).toHaveBeenCalledWith(0.001);
  });

  it('R19 a distance outside 0 to 10 turns the apply button off and marks the field', async () => {
    const { edit } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Merge by distance' }));
    const field = screen.getByRole('textbox', { name: 'Merge distance' });
    await userEvent.clear(field);
    await userEvent.type(field, '11{Enter}');
    expect((screen.getByRole('button', { name: 'Apply merge' }) as HTMLButtonElement).disabled).toBe(true);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(edit.merge).not.toHaveBeenCalled();
  });

  it('R19 Esc in the field closes only the panel: nothing is merged and the mode does not ask to apply', async () => {
    const { edit, store, onApply } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Merge by distance' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Merge distance' }), '{Escape}');
    expect(screen.queryByRole('textbox', { name: 'Merge distance' })).toBeNull();
    expect(edit.merge).not.toHaveBeenCalled();
    expect(store.getState().exitRequests).toBe(0);
    expect(onApply).not.toHaveBeenCalled();
  });

  it('R19 a click outside the panel closes it, and the Merge by distance button toggles it', async () => {
    setup();
    const open = screen.getByRole('button', { name: 'Merge by distance' });
    await userEvent.click(open);
    expect(open.getAttribute('aria-expanded')).toBe('true');
    await userEvent.click(open);
    expect(screen.queryByRole('textbox', { name: 'Merge distance' })).toBeNull();
    await userEvent.click(open);
    await userEvent.click(document.body);
    expect(screen.queryByRole('textbox', { name: 'Merge distance' })).toBeNull();
  });
});

describe('R9 Esc applies and closes the mode', () => {
  it('R9 an Esc request with no edits closes the mode at once through Apply', () => {
    const { store, onApply } = setup();
    act(() => store.getState().requestExit());
    expect(onApply).toHaveBeenCalledTimes(1);
  });

  it('R9 R27 an Esc request with edits applies at once, with no question', () => {
    const { store, onApply } = setup();
    act(() => store.getState().setCounts({ selected: 0, canUndo: true, canRedo: false, hasChanges: true }));
    act(() => store.getState().requestExit());
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('R9 mounting with an old request count does not apply by itself', () => {
    const store = createMeshEditStore();
    store.getState().requestExit();
    const onApply = vi.fn(async () => true);
    render(
      <MeshEditView
        edit={{ session: { selection: () => new Set() }, merge: vi.fn(), setTool: vi.fn(), setGizmo: vi.fn(), dispose: vi.fn() } as unknown as RunningMeshEdit}
        store={store}
        canRestore={false}
        working={false}
        onApply={onApply}
        onCancel={() => undefined}
        onRestore={async () => true}
        leavePrompt={false}
        onLeaveChoice={() => undefined}
      />,
    );
    expect(onApply).not.toHaveBeenCalled();
  });
});
