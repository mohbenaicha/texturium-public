import { describe, expect, it } from 'vitest';
import { computeLayerPictureRects } from '../../../src/app/host/renderLayerPicture';

describe('computeLayerPictureRects (mode R4: the card picture is the layer square)', () => {
  it('R4 reads the camera crop of the returned image and places it at the trim rectangle of the square', () => {
    const rects = computeLayerPictureRects({ x: 0.5, y: 0.25, w: 0.25, h: 0.5 }, { x: 0.1, y: 0.2, w: 0.5, h: 0.6 }, { width: 2000, height: 1000 }, 192);
    expect(rects.source).toEqual({ x: 1000, y: 250, w: 500, h: 500 });
    expect(rects.destination.x).toBeCloseTo(19.2);
    expect(rects.destination.y).toBeCloseTo(38.4);
    expect(rects.destination.w).toBeCloseTo(96);
    expect(rects.destination.h).toBeCloseTo(115.2);
  });

  it('R4 a camera that fills its square (no trim) fills the whole picture', () => {
    const rects = computeLayerPictureRects({ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0, y: 0, w: 1, h: 1 }, { width: 1024, height: 1024 }, 192);
    expect(rects.source).toEqual({ x: 0, y: 0, w: 512, h: 512 });
    expect(rects.destination).toEqual({ x: 0, y: 0, w: 192, h: 192 });
  });
});
