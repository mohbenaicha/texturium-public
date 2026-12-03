// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MaskDisplayControl, SET_OPEN_REASON } from '../../../src/app/masks/MaskDisplayControl';
import { closeReveal, isRevealReady, openReveal } from '../../../src/tutorial';

afterEach(cleanup);

type Props = Parameters<typeof MaskDisplayControl>[0];
const makeProps = (patch: Partial<Props> = {}): Props => ({ hasLabels: true, overlay: false, onOverlayChange: vi.fn(), opacity: 0.5, onOpacityChange: vi.fn(), lockedReason: null, controls: <p>the controls</p>, ...patch });
const setup = (patch: Partial<Props> = {}) => {
  const props = makeProps(patch);
  const view = render(
    <>
      <MaskDisplayControl {...props} />
      <button type="button">elsewhere</button>
    </>,
  );
  return { props, view, rerender: (next: Partial<Props>) => view.rerender(<><MaskDisplayControl {...makeProps({ ...patch, ...next })} /><button type="button">elsewhere</button></>) };
};
const button = () => screen.getByRole('button', { name: 'Material Masks' }) as HTMLButtonElement;
const popover = () => screen.queryByRole('dialog', { name: 'Mask display' });

describe('app/tutorial the Mask display popover in the tour (R4, R6)', () => {
  it('TestR4_the_tour_opens_and_closes_the_popover_and_changes_nothing', () => {
    const { props } = setup();
    expect(isRevealReady('mask-display')).toBe(false);
    act(() => void openReveal('mask-display'));
    expect(popover()).toBeTruthy();
    expect(isRevealReady('mask-display')).toBe(true);
    act(() => void closeReveal('mask-display'));
    expect(popover()).toBeNull();
    expect(props.onOverlayChange).not.toHaveBeenCalled();
  });

  it('TestR6_the_popover_is_not_ready_while_the_labels_cannot_be_read', () => {
    setup({ hasLabels: false });
    act(() => void openReveal('mask-display'));
    expect(isRevealReady('mask-display')).toBe(false);
  });
});

describe('mask-mode R17 R18 the Material Masks button and its popover', () => {
  it('mask-mode R17 a click opens the Mask display popover with the overlay switch, the opacity slider and the controls; a second click closes it', async () => {
    setup();
    await userEvent.click(button());
    expect(popover()).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Mask overlay' })).toBeTruthy();
    expect(screen.getByText('the controls')).toBeTruthy();
    await userEvent.click(button());
    expect(popover()).toBeNull();
  });

  it('mask-mode R17 a click elsewhere does not close the popover, and Escape does', async () => {
    setup();
    await userEvent.click(button());
    await userEvent.click(screen.getByRole('button', { name: 'elsewhere' }));
    expect(popover()).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(popover()).toBeNull();
  });

  it('mask-mode R17 while a projection set is open the button is disabled with the reason, and an open popover closes', async () => {
    const { rerender } = setup();
    await userEvent.click(button());
    expect(popover()).toBeTruthy();
    rerender({ lockedReason: SET_OPEN_REASON });
    expect(popover()).toBeNull();
    expect(button().disabled).toBe(true);
    expect(SET_OPEN_REASON).toBe('Exit the projection to edit the material masks.');
  });

  it('mask-mode R18 the overlay switch and the opacity slider report their changes', async () => {
    const { props } = setup();
    await userEvent.click(button());
    await userEvent.click(screen.getByRole('switch', { name: 'Mask overlay' }));
    expect(props.onOverlayChange).toHaveBeenCalledWith(true);
    fireEvent.change(screen.getByRole('slider', { name: 'Overlay opacity' }), { target: { value: '0.8' } });
    expect(props.onOpacityChange).toHaveBeenCalledWith(0.8);
  });

  it('mask-mode R20 with no labels the switch is off and disabled, and the controls are not drawn', async () => {
    setup({ hasLabels: false, overlay: true });
    await userEvent.click(button());
    const toggle = screen.getByRole('switch', { name: 'Mask overlay' }) as HTMLInputElement;
    expect(toggle.disabled).toBe(true);
    expect(toggle.checked).toBe(false);
    expect(screen.queryByText('the controls')).toBeNull();
  });
});
