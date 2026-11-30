// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { ProjectionsTab } from '../../../../src/projection/mode/ui/ProjectionsTab';
import type { LayerViewSnapshot } from '../../../../src/projection/mode/ui/ProjectionsTab';
import { createFakeProjectionSession } from '../fakeProjectionSession';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const DIRECTIONS = [
  { x: 0, y: 0, z: -1 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: 1, y: 0, z: 0 },
  { x: 0, y: -1, z: 0 },
  { x: 0, y: 1, z: 0 },
];

const layersWith = (pictures: (string | null)[]): LayerViewSnapshot[] => DIRECTIONS.map((viewDirection, i) => ({ pictureUrl: pictures[i] ?? null, viewDirection }));

function setup(options: { initial?: Parameters<typeof createFakeProjectionSession>[0]; pictures?: (string | null)[] } = {}) {
  const store = createModeStore();
  const session = createFakeProjectionSession(options.initial);
  render(<ProjectionsTab session={session} store={store} layers={layersWith(options.pictures ?? [])} />);
  const card = (name: string): HTMLElement => screen.getByRole('button', { name: new RegExp(name) });
  return { store, session, card };
}

describe('ProjectionsTab cards (mode R4)', () => {
  it('R4 shows one card per layer in layer order with its number and name, in one grid', () => {
    setup();
    const grid = document.querySelector('.projections-tab__grid');
    const cards = [...(grid?.querySelectorAll('button') ?? [])];
    expect(cards.map((card) => card.textContent)).toEqual(['1Front', '2Right', '3Back', '4Left', '5Top', '6Bottom']);
  });

  it('custom-cameras R24 a card carries the name of its camera in the set; a slot with no image is hidden', () => {
    const session = createFakeProjectionSession({ enabledLayers: [true, true, false, false, false, false] });
    const names = ['Camera 1', 'Camera 2', 'Unused', 'Unused', 'Unused', 'Unused'];
    render(<ProjectionsTab session={session} store={createModeStore()} layers={layersWith([]).map((layer, i) => ({ ...layer, name: names[i]! }))} />);
    expect([...document.querySelectorAll('.projections-tab__grid button')].map((card) => card.textContent)).toEqual(['1Camera 1', '2Camera 2']);
  });

  it('R4 a set with fewer pictures shows only the layers that have an image, still in order', () => {
    setup({ initial: { enabledLayers: [true, true, false, true, false, false] } });
    const cards = [...document.querySelectorAll('.projections-tab__grid button')];
    expect(cards.map((card) => card.textContent)).toEqual(['1Front', '2Right', '4Left']);
    expect(screen.queryByRole('button', { name: /Back/ })).toBeNull();
  });

  it('R4 a lone picture is one card', () => {
    setup({ initial: { enabledLayers: [false, false, false, true, false, false] } });
    expect(document.querySelectorAll('.projections-tab__grid button')).toHaveLength(1);
  });

  it('R4 a card shows its layer picture, and a plain box when there is none yet', () => {
    setup({ pictures: ['blob:front', null, null, null, null, null] });
    const pictures = document.querySelectorAll('.layer-card__picture');
    expect(pictures).toHaveLength(6);
    expect(document.querySelectorAll('img')).toHaveLength(1);
    expect(document.querySelector('img')?.getAttribute('src')).toBe('blob:front');
  });

  it('R4 the active cards are the ones aria-pressed, and follow the store', () => {
    const { store, card } = setup();
    expect(document.querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
    act(() => store.getState().setActiveLayers([false, true, false, false, false, true]));
    expect(card('Right').getAttribute('aria-pressed')).toBe('true');
    expect(card('Bottom').getAttribute('aria-pressed')).toBe('true');
    expect(card('Front').getAttribute('aria-pressed')).toBe('false');
  });

  it('R4 there is no weight bar, slider, value or auxiliary group anywhere in the tab', () => {
    setup({ initial: { layerValues: { v: [0.25, 0.5, 0.5, 0.5, 0.5, 0.5] } } });
    expect(screen.queryAllByRole('meter')).toHaveLength(0);
    expect(screen.queryAllByRole('slider')).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/0\.\d\d|Auxiliary|auxiliary/);
    expect(document.querySelector('.layer-row, .layer-row__meter, [data-testid="layer-thumbnail-placeholder"]')).toBeNull();
  });
});

describe('ProjectionsTab clicks (mode R19)', () => {
  it('R19 one card click flips that layer in the store and the session at once and asks for one flash of it', () => {
    const { store, session, card } = setup();
    fireEvent.click(card('Left'));
    expect(store.getState().activeLayers).toEqual([false, false, false, true, false, false]);
    expect(session.callsTo('setLayerActive').map((call) => call.args)).toEqual([[3, true]]);
    expect(store.getState().flashRequest).toEqual({ layer: 3, id: 1 });
    fireEvent.click(card('Left'));
    expect(store.getState().activeLayers[3]).toBe(false);
    expect(store.getState().flashRequest).toEqual({ layer: 3, id: 2 });
  });

  it('R28 cards do nothing while the engine is not ready', () => {
    const { store, session, card } = setup({ initial: { phase: 'baking' } });
    expect((card('Front') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(card('Front'));
    expect(store.getState().activeLayers[0]).toBe(false);
    expect(session.callsTo('setLayerActive')).toHaveLength(0);
  });
});

describe('ProjectionsTab weight preview (mode R36, R37)', () => {
  const overlays = (): NodeListOf<Element> => document.querySelectorAll('canvas.layer-card__weights');

  it('R36 hovering a card shows the weight picture on that card only, after the rest, and leaving removes it', async () => {
    const { session, card } = setup();
    expect(overlays()).toHaveLength(0);
    fireEvent.pointerEnter(card('Back'));
    await act(() => vi.advanceTimersByTimeAsync(150));
    expect(session.callsTo('layerWeightPreview').map((call) => call.args)).toEqual([[2, 192]]);
    expect(overlays()).toHaveLength(1);
    expect(card('Back').contains(overlays()[0] ?? null)).toBe(true);
    fireEvent.pointerLeave(card('Back'));
    expect(overlays()).toHaveLength(0);
  });

  it('R36 keyboard focus shows it too and blur removes it', async () => {
    const { session, card } = setup();
    fireEvent.focus(card('Top'));
    await act(() => vi.advanceTimersByTimeAsync(150));
    expect(session.callsTo('layerWeightPreview')).toHaveLength(1);
    expect(overlays()).toHaveLength(1);
    fireEvent.blur(card('Top'));
    expect(overlays()).toHaveLength(0);
  });

  it('R37 the overlay does not catch the pointer, so the card below keeps its hover and click', async () => {
    const { card } = setup();
    fireEvent.pointerEnter(card('Front'));
    await act(() => vi.advanceTimersByTimeAsync(150));
    const overlay = overlays()[0] as HTMLElement;
    expect(overlay.getAttribute('aria-hidden')).toBe('true');
  });

  it('R37 nothing is asked of the engine until a card is hovered, and a second hover with unchanged weights asks nothing more', async () => {
    const { session, card } = setup();
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(session.callsTo('layerWeightPreview')).toHaveLength(0);
    fireEvent.pointerEnter(card('Front'));
    await act(() => vi.advanceTimersByTimeAsync(150));
    fireEvent.pointerLeave(card('Front'));
    fireEvent.click(card('Front')); // switching a layer is not a weight change
    fireEvent.pointerEnter(card('Front'));
    expect(overlays()).toHaveLength(1); // the held picture shows at once
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(session.callsTo('layerWeightPreview')).toHaveLength(1);
  });

  it('R37 after a weight change the next hover asks once more, and the old picture is closed', async () => {
    const { session, card } = setup();
    fireEvent.pointerEnter(card('Front'));
    await act(() => vi.advanceTimersByTimeAsync(150));
    fireEvent.pointerLeave(card('Front'));
    session.applyLayerDrag({ op: 'add-remove', amount: 1 });
    fireEvent.pointerEnter(card('Front'));
    await act(() => vi.advanceTimersByTimeAsync(150));
    expect(session.callsTo('layerWeightPreview')).toHaveLength(2);
    expect(session.bitmaps.map((bitmap) => bitmap.closed)).toEqual([true, false]);
  });

  it('R37 closing the tab closes every held picture and leaves no timer', async () => {
    const { session, card } = setup();
    fireEvent.pointerEnter(card('Front'));
    await act(() => vi.advanceTimersByTimeAsync(150));
    fireEvent.pointerLeave(card('Front'));
    fireEvent.pointerEnter(card('Right'));
    cleanup();
    expect(session.bitmaps.every((bitmap) => bitmap.closed)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
