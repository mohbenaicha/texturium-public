// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { ProjectionsTab } from '../../../../src/projection/mode/ui/ProjectionsTab';
import type { LayerViewSnapshot } from '../../../../src/projection/mode/ui/ProjectionsTab';
import { describeTooltipOf } from '../../../support/tooltipDescription';
import { createFakeProjectionSession } from '../fakeProjectionSession';

afterEach(cleanup);

const DIRECTIONS = [
  { x: 0, y: 0, z: -1 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: 1, y: 0, z: 0 },
  { x: 0, y: -1, z: 0 },
  { x: 0, y: 1, z: 0 },
];

const layersWith = (pictures: (string | null)[]): LayerViewSnapshot[] => DIRECTIONS.map((viewDirection, i) => ({ thumbnailUrl: pictures[i] ?? null, viewDirection }));

function setup(options: { initial?: Parameters<typeof createFakeProjectionSession>[0]; pictures?: (string | null)[]; auxCount?: number } = {}) {
  const store = createModeStore();
  const session = createFakeProjectionSession(options.initial);
  render(<ProjectionsTab session={session} store={store} layers={layersWith(options.pictures ?? [])} auxCount={options.auxCount ?? 0} />);
  const row = (name: string): HTMLElement => screen.getByRole('button', { name: new RegExp(name) });
  return { store, session, row };
}

describe('ProjectionsTab with a layer that has no image (custom R22)', () => {
  const initial = { enabledLayers: [true, true, false, true, true, true] };

  it('custom R22 the row is dimmed, says why, and a click changes nothing', () => {
    const { store, session, row } = setup({ initial });
    const back = row('Back');
    expect((back as HTMLButtonElement).disabled).toBe(true);
    expect(back.closest('li')?.getAttribute('data-unassigned')).toBe('true');
    expect(describeTooltipOf(back)).toBe('Back. No image for this view');
    fireEvent.click(back);
    expect(store.getState().activeLayers[2]).toBe(false);
    expect(session.callsTo('setLayerActive')).toHaveLength(0);
  });

  it('custom R22 the other rows stay usable', () => {
    const { row } = setup({ initial });
    expect((row('Front') as HTMLButtonElement).disabled).toBe(false);
    expect(row('Front').closest('li')?.getAttribute('data-unassigned')).toBeNull();
  });
});

describe('ProjectionsTab', () => {
  it('R4 shows six rows in order, each with number, name and a weight meter of 0.50 by default', () => {
    setup();
    const rows = screen.getAllByRole('listitem').slice(0, 6);
    expect(rows.map((r) => within(r).getByRole('button').textContent)).toEqual(['1Front', '2Right', '3Back', '4Left', '5Top', '6Bottom']);
    const meters = screen.getAllByRole('meter');
    expect(meters).toHaveLength(6);
    for (const meter of meters) {
      expect(meter.getAttribute('aria-valuemin')).toBe('0');
      expect(meter.getAttribute('aria-valuemax')).toBe('1');
      expect(meter.getAttribute('aria-valuenow')).toBe('0.5');
      expect(meter.textContent).toBe('0.50');
    }
  });

  it('R4 the meters follow the snapshot to two decimals and update on state-changed', () => {
    const { session } = setup({ initial: { layerValues: { v: [0.5, 0.1234, 1, 0, 0.5, 0.999] } } });
    expect(screen.getAllByRole('meter').map((m) => m.textContent)).toEqual(['0.50', '0.12', '1.00', '0.00', '0.50', '1.00']);
    act(() => session.setSnapshot({ layerValues: { v: [0.25, 0.5, 0.5, 0.5, 0.5, 0.5] } }));
    expect(screen.getAllByRole('meter')[0]?.textContent).toBe('0.25');
    expect(screen.getByRole('meter', { name: 'Front weight' })).toBeTruthy();
  });

  it('R4 a layer with a picture shows it and one without shows a plain box', () => {
    setup({ pictures: ['blob:front', null, null, null, null, null] });
    const pictures = document.querySelectorAll('img');
    expect(pictures).toHaveLength(1);
    expect(pictures[0]?.getAttribute('src')).toBe('blob:front');
    expect(document.querySelectorAll('[data-testid="layer-thumbnail-placeholder"]')).toHaveLength(5);
  });

  it('R4 the active dot shows which layers are on', () => {
    const { store } = setup();
    expect(document.querySelectorAll('[data-active="true"]')).toHaveLength(0);
    act(() => store.getState().setActiveLayers([false, true, false, false, false, true]));
    expect(document.querySelectorAll('[data-active="true"]')).toHaveLength(2);
    expect(screen.getByRole('button', { name: /Right/ }).getAttribute('aria-pressed')).toBe('true');
  });

  it('R4 the auxiliary views are one collapsed group that says how many and that they are not editable', () => {
    setup({ auxCount: 3 });
    const header = screen.getByRole('button', { name: 'Auxiliary views (3, not editable)' });
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('region')).toBeNull();
    fireEvent.click(header);
    expect(screen.getByRole('region').textContent).toMatch(/cannot be edited/i);
  });

  it('R4 a set with no auxiliary views shows no group', () => {
    setup({ auxCount: 0 });
    expect(screen.queryByRole('button', { name: /Auxiliary views/ })).toBeNull();
  });

  it('R19 a single row click flips that layer in the store and pushes it to the session once the double-click window has passed', () => {
    vi.useFakeTimers();
    try {
      const { store, session, row } = setup();
      fireEvent.click(row('Left'));
      expect(store.getState().activeLayers[3]).toBe(false);
      act(() => void vi.advanceTimersByTime(300));
      expect(store.getState().activeLayers).toEqual([false, false, false, true, false, false]);
      expect(session.callsTo('setLayerActive').map((call) => call.args)).toEqual([[3, true]]);
      fireEvent.click(row('Left'));
      act(() => void vi.advanceTimersByTime(300));
      expect(store.getState().activeLayers[3]).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('R19 a double row click asks for a flash of that layer and does not toggle it', () => {
    vi.useFakeTimers();
    try {
      const { store, session, row } = setup();
      fireEvent.click(row('Left'));
      fireEvent.click(row('Left'));
      act(() => void vi.advanceTimersByTime(1000));
      expect(store.getState().flashRequest?.layer).toBe(3);
      expect(store.getState().activeLayers[3]).toBe(false);
      expect(session.callsTo('setLayerActive')).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('R28 rows do nothing while the engine is not ready', () => {
    const { store, session, row } = setup({ initial: { phase: 'baking' } });
    expect((row('Front') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(row('Front'));
    expect(store.getState().activeLayers[0]).toBe(false);
    expect(session.callsTo('setLayerActive')).toHaveLength(0);
  });
});
