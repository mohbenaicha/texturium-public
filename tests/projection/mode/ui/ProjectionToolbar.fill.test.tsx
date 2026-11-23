// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BakeResult } from '../../../../src/projection/engine';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { ProjectionToolbar } from '../../../../src/projection/mode/ui/ProjectionToolbar';
import { describeTooltipOf } from '../../../support/tooltipDescription';
import { createFakeProjectionSession } from '../fakeProjectionSession';

afterEach(cleanup);

const MASK_TOOLTIP = 'Extends the current masks to all metal-roughness map areas that are visible but not covered by a mask.';
const ALBEDO_TOOLTIP = 'Fills visible areas no camera reaches from the surface around them. Off keeps the existing texture there.';

function setup(initial: Parameters<typeof createFakeProjectionSession>[0] = {}) {
  const store = createModeStore();
  const session = createFakeProjectionSession(initial);
  const onBake = vi.fn<(result: BakeResult) => Promise<void>>(async () => undefined);
  render(
    <ProjectionToolbar session={session} store={store} bakeSizePx={2048} closeOpenStroke={vi.fn()} onEdited={vi.fn()} onExit={vi.fn(async () => undefined)} onBake={onBake} onError={vi.fn()} onBusyChange={vi.fn()} />,
  );
  return { store, session, onBake };
}
const positionOf = (element: Element, other: Element): 'before' | 'after' => (element.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING ? 'before' : 'after');

describe('the Existing switch (mode R39)', () => {
  it('mode R39 an albedo set shows "Existing texture" directly after Debug view, off by default', () => {
    setup();
    const existing = screen.getByRole('switch', { name: 'Existing texture' });
    const debug = screen.getByRole('switch', { name: 'Debug view' });
    expect(existing).toHaveProperty('ariaChecked', 'false');
    expect(positionOf(debug, existing)).toBe('before');
    expect(positionOf(existing, screen.getByRole('button', { name: 'Reset' }))).toBe('before');
    expect(screen.queryByRole('switch', { name: 'Existing masks' })).toBeNull();
  });

  it('mode R39 a mask set shows "Existing masks" instead', () => {
    setup({ kind: 'mask', maxActiveLayers: 1 });
    expect(screen.getByRole('switch', { name: 'Existing masks' })).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Existing texture' })).toBeNull();
  });

  it('mode R39 a press calls setExistingView(true), the next one false, and never reaches bake', () => {
    const { session } = setup();
    const toggle = screen.getByRole('switch', { name: 'Existing texture' });
    fireEvent.click(toggle);
    expect(session.callsTo('setExistingView').map((call) => call.args)).toEqual([[true]]);
    expect(screen.getByRole('switch', { name: 'Existing texture' })).toHaveProperty('ariaChecked', 'true');
    fireEvent.click(screen.getByRole('switch', { name: 'Existing texture' }));
    expect(session.callsTo('setExistingView').map((call) => call.args)).toEqual([[true], [false]]);
    expect(session.callsTo('bake')).toHaveLength(0);
  });

  it('mode R39 with nothing to show it is disabled with the exact reason, for each kind', () => {
    setup({ existingAvailable: false });
    const albedo = screen.getByRole('switch', { name: 'Existing texture' });
    expect(albedo).toHaveProperty('disabled', true);
    expect(describeTooltipOf(albedo)).toContain('There is no existing texture.');
    cleanup();
    setup({ kind: 'mask', maxActiveLayers: 1, existingAvailable: false });
    const masks = screen.getByRole('switch', { name: 'Existing masks' });
    expect(masks).toHaveProperty('disabled', true);
    expect(describeTooltipOf(masks)).toContain('There are no masks yet.');
  });

  it('mode R39 while Debug view is on the switch is off and disabled with "Turn off Debug view to see it."', () => {
    const { session } = setup({ existingAvailable: true });
    fireEvent.click(screen.getByRole('switch', { name: 'Existing texture' }));
    expect(screen.getByRole('switch', { name: 'Existing texture' })).toHaveProperty('ariaChecked', 'true');
    fireEvent.click(screen.getByRole('switch', { name: 'Debug view' }));
    const existing = screen.getByRole('switch', { name: 'Existing texture' });
    expect(session.callsTo('setDebugProjection').map((call) => call.args)).toEqual([[true]]);
    expect(existing).toHaveProperty('ariaChecked', 'false');
    expect(existing).toHaveProperty('disabled', true);
    expect(describeTooltipOf(existing)).toContain('Turn off Debug view to see it.');
    fireEvent.click(screen.getByRole('switch', { name: 'Debug view' }));
    expect(screen.getByRole('switch', { name: 'Existing texture' })).toHaveProperty('disabled', false);
  });

  it('mode R39 the switch follows the snapshot, so a new entry (a fresh snapshot with it off) shows it off', () => {
    const { session } = setup({ existingOn: true });
    expect(screen.getByRole('switch', { name: 'Existing texture' })).toHaveProperty('ariaChecked', 'true');
    act(() => session.setSnapshot({ existingOn: false }));
    expect(screen.getByRole('switch', { name: 'Existing texture' })).toHaveProperty('ariaChecked', 'false');
  });
});

describe('the Fill gaps switch (mode R40)', () => {
  it('mode R40 an albedo set has Fill gaps in its own row after Existing texture, off by default, with the albedo tooltip', () => {
    setup();
    const fill = screen.getByRole('switch', { name: 'Fill gaps' });
    expect(fill).toHaveProperty('ariaChecked', 'false');
    expect(describeTooltipOf(fill)).toContain(ALBEDO_TOOLTIP);
    expect(positionOf(screen.getByRole('switch', { name: 'Existing texture' }), fill)).toBe('before');
    expect(screen.getByRole('slider', { name: 'Strength' })).toBeTruthy();
  });

  it('mode R40 a mask set drops Strength and Softness, keeps Size and shows Fill gaps with the mask tooltip', () => {
    setup({ kind: 'mask', maxActiveLayers: 1 });
    expect(screen.queryByRole('slider', { name: 'Strength' })).toBeNull();
    expect(screen.queryByRole('slider', { name: 'Softness' })).toBeNull();
    expect(screen.getByRole('slider', { name: 'Size' })).toBeTruthy();
    const fill = screen.getByRole('switch', { name: 'Fill gaps' });
    expect(fill).toHaveProperty('ariaChecked', 'false');
    expect(describeTooltipOf(fill)).toContain(MASK_TOOLTIP);
  });

  it('mode R40 Bake passes fill false by default and fill true after the switch was pressed', async () => {
    const { session } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Bake' }));
    expect(session.callsTo('bake')[0]!.args[0]).toMatchObject({ sizePx: 2048 });
    expect((session.callsTo('bake')[0]!.args[0] as { fill?: boolean }).fill ?? false).toBe(false);
    await act(async () => session.finishBake({ ok: true, value: { pixels: new Uint8ClampedArray(4), sizePx: 1, touched: new Uint8Array(1), fillStats: { filledPct: 0, unfilledPct: 0 } } as BakeResult }));
    cleanup();
    const second = setup();
    fireEvent.click(screen.getByRole('switch', { name: 'Fill gaps' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bake' }));
    expect((second.session.callsTo('bake')[0]!.args[0] as { fill?: boolean }).fill).toBe(true);
  });

  it('mode R40 in a mask set the Bake also passes the switch', () => {
    const { session } = setup({ kind: 'mask', maxActiveLayers: 1 });
    fireEvent.click(screen.getByRole('switch', { name: 'Fill gaps' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bake masks' }));
    expect((session.callsTo('bake')[0]!.args[0] as { fill?: boolean }).fill).toBe(true);
  });

  it('mode R40 the choice is not kept: a new toolbar (a new entry) starts with it off', () => {
    setup();
    fireEvent.click(screen.getByRole('switch', { name: 'Fill gaps' }));
    expect(screen.getByRole('switch', { name: 'Fill gaps' })).toHaveProperty('ariaChecked', 'true');
    cleanup();
    setup();
    expect(screen.getByRole('switch', { name: 'Fill gaps' })).toHaveProperty('ariaChecked', 'false');
  });

  it('mode R40 both switches are inert while a bake runs', () => {
    const { session } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Bake' }));
    expect(session.getSnapshot().phase).toBe('baking');
    expect(screen.getByRole('switch', { name: 'Fill gaps' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('switch', { name: 'Existing texture' })).toHaveProperty('disabled', true);
  });
});
