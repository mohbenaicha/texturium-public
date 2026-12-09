// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGenerateStore } from '../../../src/generation/generateStore';
import { createRunLogStore } from '../../../src/generation/runLogStore';
import { hasSavedSettingChanged, selectSavedSettings } from '../../../src/generation/savedPanelSettings';
import { GeneratePanel } from '../../../src/generation/ui/GeneratePanel';

afterEach(cleanup);

function setup(onUpscaleChange?: (choice: 'none' | '2x') => void) {
  const store = createGenerateStore();
  store.getState().setSceneState({ hasModel: true, hasUvs: true });
  render(<GeneratePanel projectId="p1" store={store} logStore={createRunLogStore()} readImageFile={vi.fn()} today="2026-12-03" onGenerate={vi.fn()} onGenerateUv={vi.fn()} onCancel={vi.fn()} onRetry={vi.fn()} onPreviewAtlas={vi.fn()} {...(onUpscaleChange === undefined ? {} : { onUpscaleChange })} />);
  return store;
}

const box = () => screen.queryByRole('combobox', { name: 'Upscale' }) ?? screen.queryByRole('button', { name: /Upscale/ });
const pick = async (name: string) => {
  const user = userEvent.setup();
  await user.click(box()!);
  await user.click(screen.getByRole('option', { name }));
};

describe('the Upscale dropdown (upscale R1, R2)', () => {
  it('TestR1_it_is_None_by_default_and_offers_2x_beside_Resolution', async () => {
    const store = setup();
    expect(store.getState().upscale).toBe('none');
    expect(box()!.textContent).toContain('None');
    expect(box()!.closest('.generate-panel__pair')!.textContent).toContain('Resolution');
    await pick('2x');
    expect(store.getState().upscale).toBe('2x');
  });

  it('TestR1_the_choice_goes_to_the_handler_when_there_is_one', async () => {
    const onUpscaleChange = vi.fn();
    const store = setup(onUpscaleChange);
    await pick('2x');
    expect(onUpscaleChange).toHaveBeenCalledWith('2x');
    expect(store.getState().upscale).toBe('none');
  });

  it('TestR1_it_is_there_in_custom_mode_and_only_for_albedo', () => {
    const store = setup();
    act(() => store.getState().setMode('custom'));
    expect(box()).not.toBeNull();
    act(() => store.setState({ channel: 'metal-rough' }));
    expect(box()).toBeNull();
  });

  it('TestR1_it_is_disabled_while_a_run_is_in_progress', () => {
    const store = setup();
    act(() => store.setState({ status: 'running' }));
    expect(box()).toHaveProperty('disabled', true);
  });

  it('TestR2_the_choice_is_one_of_the_saved_panel_settings', () => {
    const store = createGenerateStore();
    const before = store.getState();
    before.setUpscale('2x');
    const after = store.getState();
    expect(selectSavedSettings(after as never).upscale).toBe('2x');
    expect(hasSavedSettingChanged(after as never, before as never)).toBe(true);
  });
});
