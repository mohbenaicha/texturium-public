// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { isKeyboardClaimedBy } from '../../../../src/projection/mode/input/isKeyboardClaimedBy';

afterEach(() => {
  document.body.innerHTML = '';
});

function mount(html: string): Element {
  document.body.innerHTML = html;
  return document.body.firstElementChild as Element;
}

describe('isKeyboardClaimedBy', () => {
  it('mode R5 leaves the keys to the mode when nothing has focus', () => {
    expect(isKeyboardClaimedBy(null)).toBe(false);
  });

  it('mode R5 leaves the keys to the mode for a target that is not an element', () => {
    expect(isKeyboardClaimedBy(window)).toBe(false);
    expect(isKeyboardClaimedBy(document)).toBe(false);
  });

  it('mode R5 leaves the keys to the mode on plain elements and buttons', () => {
    expect(isKeyboardClaimedBy(mount('<div></div>'))).toBe(false);
    expect(isKeyboardClaimedBy(mount('<button>Go</button>'))).toBe(false);
    expect(isKeyboardClaimedBy(mount('<canvas></canvas>'))).toBe(false);
  });

  it.each(['text', 'search', 'number', 'email', 'password', 'url', 'tel'])('mode R5 a %s input claims the keys', (type) => {
    expect(isKeyboardClaimedBy(mount(`<input type="${type}" />`))).toBe(true);
  });

  it('mode R5 an input without a type attribute is a text field and claims the keys', () => {
    expect(isKeyboardClaimedBy(mount('<input />'))).toBe(true);
  });

  it.each(['button', 'checkbox', 'radio', 'range', 'color', 'submit', 'reset', 'image', 'file'])('mode R5 a %s input does not take letters, so the keys still work', (type) => {
    expect(isKeyboardClaimedBy(mount(`<input type="${type}" />`))).toBe(false);
  });

  it('mode R5 a textarea or a select claims the keys', () => {
    expect(isKeyboardClaimedBy(mount('<textarea></textarea>'))).toBe(true);
    expect(isKeyboardClaimedBy(mount('<select><option>a</option></select>'))).toBe(true);
  });

  it('mode R5 an element inside a dialog claims the keys, including a slider', () => {
    const root = mount('<div role="dialog"><input type="range" /></div>');
    expect(isKeyboardClaimedBy(root)).toBe(true);
    expect(isKeyboardClaimedBy(root.querySelector('input'))).toBe(true);
    const alert = mount('<div role="alertdialog"><button>OK</button></div>');
    expect(isKeyboardClaimedBy(alert.querySelector('button'))).toBe(true);
    const native = mount('<dialog><button>OK</button></dialog>');
    expect(isKeyboardClaimedBy(native.querySelector('button'))).toBe(true);
  });

  it('mode R5 a contenteditable region and its children claim the keys', () => {
    const editable = mount('<div contenteditable="true"><span>x</span></div>');
    expect(isKeyboardClaimedBy(editable)).toBe(true);
    expect(isKeyboardClaimedBy(editable.querySelector('span'))).toBe(true);
    expect(isKeyboardClaimedBy(mount('<div contenteditable=""></div>'))).toBe(true);
  });

  it('mode R5 contenteditable="false" does not claim the keys', () => {
    expect(isKeyboardClaimedBy(mount('<div contenteditable="false"></div>'))).toBe(false);
  });
});
