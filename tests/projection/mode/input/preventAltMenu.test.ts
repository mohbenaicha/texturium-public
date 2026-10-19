// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { attachAltMenuGuard } from '../../../../src/projection/mode/input/preventAltMenu';

let detach: (() => void) | null = null;
afterEach(() => {
  detach?.();
  detach = null;
  document.body.innerHTML = '';
});

const release = (key: string, target: EventTarget = document): KeyboardEvent => {
  const event = new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};

describe('attachAltMenuGuard', () => {
  it('R23 releasing Alt is default-prevented', () => {
    detach = attachAltMenuGuard(document);
    expect(release('Alt').defaultPrevented).toBe(true);
  });

  it('R23 releasing other keys is left alone', () => {
    detach = attachAltMenuGuard(document);
    expect(release('Shift').defaultPrevented).toBe(false);
    expect(release('a').defaultPrevented).toBe(false);
  });

  it('R23 after the guard is detached Alt is free again', () => {
    attachAltMenuGuard(document)();
    expect(release('Alt').defaultPrevented).toBe(false);
  });

  it('R23 in a text field Alt is left alone', () => {
    detach = attachAltMenuGuard(document);
    const input = document.createElement('input');
    input.type = 'text';
    document.body.append(input);
    expect(release('Alt', input).defaultPrevented).toBe(false);
  });
});
