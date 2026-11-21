import { describe, expect, it } from 'vitest';
import { expandToRgba } from '../../../src/app/masks/greyPng';

describe('expanding a map to RGBA (mask-mode R14, R15)', () => {
  it('mask-mode R14 a grey value fills the three colour channels and the alpha is opaque', () => {
    const rgba = expandToRgba({ width: 2, height: 1, channels: 1, data: new Uint8Array([10, 200]) });
    expect([...rgba]).toEqual([10, 10, 10, 255, 200, 200, 200, 255]);
  });

  it('mask-mode R14 a three-channel image gets an opaque alpha and a four-channel one keeps its own', () => {
    expect([...expandToRgba({ width: 1, height: 1, channels: 3, data: new Uint8Array([1, 2, 3]) })]).toEqual([1, 2, 3, 255]);
    expect([...expandToRgba({ width: 1, height: 1, channels: 4, data: new Uint8Array([1, 2, 3, 4]) })]).toEqual([1, 2, 3, 4]);
  });
});
