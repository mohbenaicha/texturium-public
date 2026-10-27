import { describe, expect, it } from 'vitest';
import { parseCssColour } from '../../../src/app/uv/cssColour';

describe('parseCssColour', () => {
  it('viewport-layout R7 reads the rgb() text a browser gives for a computed colour', () => {
    expect(parseCssColour('rgb(150, 146, 138)')).toEqual([150 / 255, 146 / 255, 138 / 255, 1]);
  });

  it('viewport-layout R7 reads rgba() and the slash form with an alpha', () => {
    expect(parseCssColour('rgba(255, 0, 51, 0.5)')).toEqual([1, 0, 51 / 255, 0.5]);
    expect(parseCssColour('rgb(0 255 0 / 25%)')).toEqual([0, 1, 0, 0.25]);
  });

  it('viewport-layout R7 anything else becomes a visible mid grey', () => {
    expect(parseCssColour('')).toEqual([0.6, 0.6, 0.6, 1]);
    expect(parseCssColour('color(display-p3 1 0 0)')).toEqual([0.6, 0.6, 0.6, 1]);
  });
});
