// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { describeCardSettings, SettingsPopover } from '../../../../src/generation';
import { useDismiss } from '../../../../src/ui-kit';
import { useRef } from 'react';

afterEach(cleanup);

const show = () => render(<SettingsPopover name="Image 1" summary={['Sunburst', '1K', 'low']}><input aria-label="Field" /></SettingsPopover>);
const line = () => screen.getByRole('button', { name: 'Image 1 settings' });
const field = () => screen.queryByRole('textbox', { name: 'Field' });
const wrapper = () => line().parentElement!;

describe('custom R55 settings summary', () => {
  it('custom R55 writes the settings on one line and holds the fields back', () => {
    show();
    expect(line().textContent).toBe('Sunburst | 1K | low');
    expect(field()).toBeNull();
  });

  it.each([
    ['pointing at it', () => fireEvent.pointerEnter(wrapper())],
    ['focusing it', () => fireEvent.focus(line())],
    ['clicking it', () => fireEvent.click(line())],
  ])('custom R55 %s opens the popover', (_how, open) => {
    show();
    open();
    expect(field()).not.toBeNull();
  });

  it('custom R55 closes when the pointer leaves, unless the focus is inside', () => {
    show();
    fireEvent.pointerEnter(wrapper());
    fireEvent.pointerLeave(wrapper());
    expect(field()).toBeNull();
    fireEvent.pointerEnter(wrapper());
    field()!.focus();
    fireEvent.pointerLeave(wrapper());
    expect(field()).not.toBeNull();
  });

  it('custom R55 closes when the focus leaves it', () => {
    render(
      <>
        <SettingsPopover name="Image 1" summary={['a']}><input aria-label="Field" /></SettingsPopover>
        <button type="button">Elsewhere</button>
      </>,
    );
    line().focus();
    fireEvent.focus(line());
    fireEvent.blur(line(), { relatedTarget: screen.getByRole('button', { name: 'Elsewhere' }) });
    expect(field()).toBeNull();
  });

  it('custom R55 Escape closes the popover alone, and a press outside closes it too', () => {
    const outer = vi.fn();
    function Host(): React.JSX.Element {
      const region = useRef<HTMLDivElement>(null);
      useDismiss(true, region, outer, false);
      return <div ref={region}><SettingsPopover name="Image 1" summary={['a']}><input aria-label="Field" /></SettingsPopover></div>;
    }
    render(<Host />);
    fireEvent.click(line());
    field()!.focus();
    fireEvent.keyDown(field()!, { key: 'Escape' });
    expect(field()).toBeNull();
    expect(outer).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(line());
    fireEvent.click(line());
    fireEvent.pointerDown(document.body);
    expect(field()).toBeNull();
  });

  it('custom R55 describeCardSettings leaves a missing quality out and says when no model is chosen', () => {
    expect(describeCardSettings('Sunburst', '2K', 'low')).toEqual(['Sunburst', '2K', 'low']);
    expect(describeCardSettings('Nano', '1K', null)).toEqual(['Nano', '1K']);
    expect(describeCardSettings('', '1K', null)).toEqual(['No model', '1K']);
  });
});
