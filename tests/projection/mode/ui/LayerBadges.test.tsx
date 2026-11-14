// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { LayerBadges } from '../../../../src/projection/mode/ui/LayerBadges';
import { describeTooltipOf } from '../../../support/tooltipDescription';
import { createFakeProjectionSession } from '../fakeProjectionSession';

afterEach(cleanup);

function setup(initial: Parameters<typeof createFakeProjectionSession>[0] = {}) {
  const store = createModeStore();
  const session = createFakeProjectionSession(initial);
  render(<LayerBadges session={session} store={store} />);
  const badge = (n: number): HTMLElement => screen.getByRole('button', { name: new RegExp(`^${n}\\b`) });
  return { store, session, badge };
}

describe('LayerBadges with a layer that has no image (custom R22)', () => {
  it('custom R22 its badge is disabled and says why; the others stay usable', () => {
    const { badge } = setup({ enabledLayers: [true, true, false, true, true, true] });
    expect((badge(3) as HTMLButtonElement).disabled).toBe(true);
    expect(describeTooltipOf(badge(3))).toMatch(/^3 .+\. No image for this view$/);
    expect((badge(1) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('LayerBadges', () => {
  it('R19 shows badges 1 to 6 and marks the active layers', () => {
    const { store, badge } = setup();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['1', '2', '3', '4', '5', '6']);
    act(() => store.getState().setActiveLayers([true, false, false, true, false, false]));
    expect(badge(1).getAttribute('aria-pressed')).toBe('true');
    expect(badge(2).getAttribute('aria-pressed')).toBe('false');
    expect(badge(4).getAttribute('aria-pressed')).toBe('true');
  });

  it('R19 a single badge click flips that layer in the store and tells the session once the double-click window has passed', () => {
    vi.useFakeTimers();
    try {
      const { store, session, badge } = setup();
      fireEvent.click(badge(3));
      expect(store.getState().activeLayers[2]).toBe(false);
      act(() => void vi.advanceTimersByTime(300));
      expect(store.getState().activeLayers[2]).toBe(true);
      expect(session.callsTo('setLayerActive').map((call) => call.args)).toEqual([[2, true]]);
      fireEvent.click(badge(3));
      act(() => void vi.advanceTimersByTime(300));
      expect(store.getState().activeLayers[2]).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('R19 a double badge click asks for a flash of that layer and does not toggle it', () => {
    vi.useFakeTimers();
    try {
      const { store, session, badge } = setup();
      fireEvent.click(badge(3));
      fireEvent.click(badge(3));
      act(() => void vi.advanceTimersByTime(1000));
      expect(store.getState().flashRequest?.layer).toBe(2);
      expect(store.getState().activeLayers[2]).toBe(false);
      expect(session.callsTo('setLayerActive')).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('R19 each badge is named by the layer it stands for', () => {
    setup();
    expect(screen.getByRole('button', { name: '1 Front' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '6 Bottom' })).toBeTruthy();
  });

  it('R28 badges do nothing while the engine is not ready', () => {
    const { store, session, badge } = setup({ phase: 'rebuilding' });
    expect((badge(1) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(badge(1));
    expect(store.getState().activeLayers[0]).toBe(false);
    expect(session.callsTo('setLayerActive')).toHaveLength(0);
    act(() => session.setSnapshot({ phase: 'ready' }));
    expect((badge(1) as HTMLButtonElement).disabled).toBe(false);
  });

  it('R19 the disabled prop turns the badges off too', () => {
    const store = createModeStore();
    render(<LayerBadges session={createFakeProjectionSession()} store={store} disabled />);
    expect((screen.getByRole('button', { name: '1 Front' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
