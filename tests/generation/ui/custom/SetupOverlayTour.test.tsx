// @vitest-environment jsdom
import { act, cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { REVEAL_SETUP_CUSTOM } from '../../../../src/generation/ui/custom/useSetupDrafts';
import { closeReveal, isRevealReady, openReveal } from '../../../../src/tutorial';
import { setupOverlay } from './setupHarness';

afterEach(cleanup);

const selected = (name: string): string | null => screen.getByRole('tab', { name }).getAttribute('aria-selected');

describe('app/tutorial the setup overlay in the tour (R4)', () => {
  it('TestR4_the_tour_shows_the_custom_tab_and_goes_back_without_confirming', () => {
    const { props } = setupOverlay();
    act(() => void openReveal(REVEAL_SETUP_CUSTOM));
    expect(selected('Custom')).toBe('true');
    act(() => void closeReveal(REVEAL_SETUP_CUSTOM));
    expect(selected('Simple')).toBe('true');
    expect(props.onConfirm).not.toHaveBeenCalled();
  });

  it('TestR9_the_custom_tab_is_ready_only_once_it_shows', () => {
    setupOverlay();
    expect(isRevealReady(REVEAL_SETUP_CUSTOM)).toBe(false);
    act(() => void openReveal(REVEAL_SETUP_CUSTOM));
    expect(isRevealReady(REVEAL_SETUP_CUSTOM)).toBe(true);
  });
});
