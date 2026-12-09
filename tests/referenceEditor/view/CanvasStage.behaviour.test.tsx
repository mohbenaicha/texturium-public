// @vitest-environment jsdom
// The stage's view (fit, pan, zoom) and strokes. Ring, settings, rebinding and unmount: CanvasStage.settings.test.tsx.
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { at, boundary, FITTED, installStageFakes, openStage as open, PAINT, RECT, RED, removeStageFakes, runFrames, STAGE_RECT } from './stageFixture';

beforeEach(installStageFakes);
afterEach(removeStageFakes);

describe('CanvasStage view: fit, pan and zoom (reference-editor R5)', () => {
  it('R5 on mount the picture is fitted, both canvases take its size and its transform, and pixels are drawn square', () => {
    const { picture, overlay } = open();
    for (const canvas of [picture, overlay]) {
      expect([canvas.width, canvas.height]).toEqual([64, 64]);
      expect(canvas.style.transform).toBe(FITTED);
      expect(canvas.style.imageRendering).toBe('pixelated');
    }
    expect(boundary.context.putImageData).toHaveBeenCalled(); // painted at once, without waiting for a frame
  });

  it('R5 a Space-drag moves the picture by the pointer movement and changes no pixel', () => {
    const s = open();
    s.space('keydown');
    s.down(at(10, 10));
    s.move({ clientX: at(10, 10).clientX + 30, clientY: at(10, 10).clientY - 12 });
    s.up();
    s.space('keyup');
    expect(s.viewNow()).toEqual({ x: 46, y: 4, scale: 4 });
    expect(s.painted()).toBe(0);
    s.drag([0, 0], [0, 0]); // Space released: the next drag does not pan
    expect(s.viewNow()).toEqual({ x: 46, y: 4, scale: 4 });
  });

  it('R5 a middle-button drag pans, with the default of the button press prevented', () => {
    const s = open();
    expect(s.down(at(10, 10), 1).defaultPrevented).toBe(true);
    s.move({ clientX: at(10, 10).clientX - 8, clientY: at(10, 10).clientY + 20 });
    s.up();
    expect(s.viewNow()).toEqual({ x: 8, y: 36, scale: 4 });
    expect(s.painted()).toBe(0);
  });

  it('R5 an arrow key pans by a tenth of the stage', () => {
    for (const [name, dx, dy] of [['ArrowLeft', 28.8, 0], ['ArrowRight', -28.8, 0], ['ArrowUp', 0, 28.8], ['ArrowDown', 0, -28.8]] as const) {
      const s = open();
      expect(s.press(name).defaultPrevented).toBe(true);
      expect(s.viewNow().x).toBeCloseTo(16 + dx, 6);
      expect(s.viewNow().y).toBeCloseTo(16 + dy, 6);
      cleanup();
    }
  });

  it('R5 the wheel zooms around the pointer and prevents the page scroll', () => {
    const s = open();
    const where = at(10, 20);
    const stagePoint = { x: where.clientX - STAGE_RECT.left, y: where.clientY - STAGE_RECT.top };
    const under = () => { const v = s.viewNow(); return { x: (stagePoint.x - v.x) / v.scale, y: (stagePoint.y - v.y) / v.scale }; };
    const before = under();
    expect(s.wheel(-100, where).defaultPrevented).toBe(true);
    expect(s.viewNow().scale).toBeGreaterThan(4);
    expect(under().x).toBeCloseTo(before.x, 6);
    expect(under().y).toBeCloseTo(before.y, 6);
  });

  it('R5 zoom stays between 5 % and 3200 %, and at or below 200 % pixels are smoothed', () => {
    const s = open();
    for (let i = 0; i < 60; i += 1) s.wheel(-100, at(10, 10));
    expect(s.viewNow().scale).toBe(32);
    for (let i = 0; i < 60; i += 1) s.wheel(100, at(10, 10));
    expect(s.viewNow().scale).toBe(0.05);
    expect(s.picture.style.imageRendering).toBe('auto');
  });

  it('R5 handle.zoom zooms around the stage centre and handle.fit returns to the fitted view', () => {
    const s = open();
    s.handle().zoom(2);
    expect(s.viewNow()).toEqual({ x: -112, y: -112, scale: 8 });
    s.handle().fit();
    expect(s.picture.style.transform).toBe(FITTED);
  });

  it('R5 a resize refits until the user moves the view, and again after handle.fit()', () => {
    const s = open();
    const small = { ...STAGE_RECT, width: 160, height: 160 };
    boundary.rect = small;
    boundary.resize();
    expect(s.viewNow()).toEqual({ x: 16, y: 16, scale: 2 });
    s.wheel(-100, at(10, 10));
    const zoomed = s.picture.style.transform;
    boundary.rect = STAGE_RECT;
    boundary.resize();
    expect(s.picture.style.transform).toBe(zoomed);
    s.handle().fit();
    expect(s.picture.style.transform).toBe(FITTED);
    boundary.rect = small;
    boundary.resize();
    expect(s.viewNow()).toEqual({ x: 16, y: 16, scale: 2 });
  });

  it('R5 after a pan or a zoom (arrow key, middle drag or handle.zoom) a resize keeps the view', () => {
    const moves: Array<(s: ReturnType<typeof open>) => void> = [
      (s) => { s.press('ArrowLeft'); },
      (s) => { s.down(at(1, 1), 1); s.move(at(3, 3)); s.up(); },
      (s) => { s.handle().zoom(0.5); },
    ];
    for (const userMoves of moves) {
      const s = open();
      userMoves(s);
      const kept = s.picture.style.transform;
      boundary.rect = { ...STAGE_RECT, width: 160, height: 160 };
      boundary.resize();
      expect(s.picture.style.transform).toBe(kept);
      boundary.rect = STAGE_RECT;
      cleanup();
    }
  });

  it('R5 after the user moved the view, a resize still takes the new stage position for later pointer moves', () => {
    const s = open();
    s.handle().zoom(2);
    s.handle().zoom(0.5); // back to scale 4, now counted as moved by the user
    boundary.rect = { ...STAGE_RECT, left: STAGE_RECT.left + 40 };
    boundary.resize();
    s.move({ clientX: at(10, 5).clientX + 40, clientY: at(10, 5).clientY });
    expect(s.ring().x).toBeCloseTo(16 + 10.5 * 4, 6);
  });
});

describe('CanvasStage strokes (reference-editor R7, R9, R10, R13, R14, R15, R19)', () => {
  it('R7 R14 down, move and up paint the pixels along the path; one undo restores the bytes', () => {
    const s = open();
    const before = s.doc.raster.bytes.slice();
    s.drag([5, 5], [10, 5]);
    for (let x = 5; x <= 10; x += 1) expect(s.pixel(x, 5)).toBe(RED);
    expect(s.painted()).toBe(6);
    expect(s.first.onChanged).toHaveBeenCalled();
    s.press('z', { ctrlKey: true });
    expect(s.doc.raster.bytes).toEqual(before);
    s.press('Z', { ctrlKey: true, shiftKey: true });
    expect(s.painted()).toBe(6);
  });

  it('R7 the changed pixels reach the picture canvas on the next frame', () => {
    const s = open();
    boundary.context.putImageData.mockClear();
    s.drag([5, 5], [10, 5]);
    expect(boundary.context.putImageData).not.toHaveBeenCalled();
    expect(boundary.frames.size).toBe(1);
    runFrames();
    expect(boundary.context.putImageData.mock.calls.some((call) => call.length === 7)).toBe(true); // the picture's dirty-rectangle form
  });

  it('R9 a rectangle drag draws the rubber band on the next frame, and not after release', () => {
    const s = open(RECT);
    s.down(at(4, 6));
    s.move(at(19, 13));
    runFrames();
    expect(boundary.context.strokeRect).toHaveBeenLastCalledWith(4.5, 6.5, 15, 7);
    s.up(at(19, 13));
    boundary.context.strokeRect.mockClear();
    runFrames();
    expect(boundary.context.strokeRect).not.toHaveBeenCalled();
    expect(s.selected()).toBe(16 * 8);
  });

  it('R10 Esc, blur and pointercancel during a drag leave the bytes as before', () => {
    const cancels: Array<(s: ReturnType<typeof open>) => void> = [
      (s) => { s.press('Escape'); },
      () => { window.dispatchEvent(new Event('blur')); },
      (s) => { s.pointer('pointercancel', at(10, 5)); },
    ];
    for (const cancel of cancels) {
      const s = open();
      const before = s.doc.raster.bytes.slice();
      s.down(at(5, 5));
      s.move(at(10, 5));
      expect(s.painted()).toBe(6);
      s.first.onChanged.mockClear();
      cancel(s);
      expect(s.first.onChanged).toHaveBeenCalled();
      expect(s.doc.raster.bytes).toEqual(before);
      s.move(at(20, 5));
      expect(s.doc.raster.bytes).toEqual(before);
      expect(s.doc.canUndo).toBe(false);
      cleanup();
    }
  });

  it('R10 Esc with a select tool and a selection clears it', () => {
    const s = open(RECT);
    s.drag([4, 6], [19, 13]);
    s.press('Escape');
    expect(s.selected()).toBe(0);
  });

  it('R10 R14 during a drag undo is ignored and apply is not accepted', () => {
    const s = open();
    s.drag([0, 0], [0, 0]);
    s.down(at(5, 5));
    s.handle().run('undo');
    s.press('z', { ctrlKey: true });
    expect(s.pixel(0, 0)).toBe(RED);
    expect(s.handle().accepts('apply')).toBe(false);
    s.up();
    expect(s.handle().accepts('apply')).toBe(true);
  });

  it('R10 during a pan a document command is ignored', () => {
    const s = open();
    s.drag([0, 0], [0, 0]);
    s.down(at(5, 5), 1);
    s.handle().run('undo');
    expect(s.pixel(0, 0)).toBe(RED);
    expect(s.handle().accepts('undo')).toBe(false);
  });

  it('R6 [ and ] ask for a brush step only while idle', () => {
    const s = open();
    s.press('[');
    s.press(']');
    expect(s.first.onBrushStep.mock.calls).toEqual([[-1], [1]]);
    s.down(at(5, 5));
    s.press(']');
    expect(s.first.onBrushStep).toHaveBeenCalledTimes(2);
  });

  it('R5 R14 keys typed into a text field are ignored, and Space on a button is left to the button', () => {
    const s = open();
    s.drag([0, 0], [0, 0]);
    const input = document.body.appendChild(document.createElement('input'));
    const button = document.body.appendChild(document.createElement('button'));
    expect(s.key('keydown', { key: 'z', ctrlKey: true }, input).defaultPrevented).toBe(false);
    expect(s.pixel(0, 0)).toBe(RED);
    for (const target of [input, button]) {
      expect(s.space('keydown', target).defaultPrevented).toBe(false);
      s.drag([1, 1], [1, 1]); // paints: Space was not taken as held
      expect(s.pixel(1, 1)).toBe(RED);
    }
    expect(s.space('keydown').defaultPrevented).toBe(true);
    s.space('keyup');
    expect(s.key('keydown', { key: 'z', ctrlKey: true }, button).defaultPrevented).toBe(true);
  });

  it('R5 the context menu is suppressed on the stage', () => {
    const s = open();
    expect(s.pointer('contextmenu', at(1, 1)).defaultPrevented).toBe(true);
  });

  it('R13 crop makes both canvases the size of the selection box and refits; undo restores them', () => {
    const s = open(RECT);
    s.drag([4, 6], [19, 13]);
    s.handle().zoom(2);
    s.handle().run('crop');
    for (const canvas of [s.picture, s.overlay]) {
      expect([canvas.width, canvas.height]).toEqual([16, 8]);
      expect(canvas.style.transform).toBe('translate(16px, 80px) scale(16)');
    }
    s.handle().run('undo');
    expect([s.picture.width, s.picture.height]).toEqual([64, 64]);
    expect(s.picture.style.transform).toBe(FITTED);
  });

  it('R15 flushAndEncode paints what is still pending before it encodes the picture canvas', async () => {
    const s = open();
    const blob = new Blob(['png']);
    let paintsAtEncode = 0;
    let encoded: HTMLCanvasElement | null = null;
    Object.assign(s.picture, { toBlob: (done: BlobCallback) => { encoded = s.picture; paintsAtEncode = boundary.context.putImageData.mock.calls.length; done(blob); } });
    boundary.context.putImageData.mockClear();
    s.drag([5, 5], [10, 5]);
    await expect(s.handle().flushAndEncode()).resolves.toBe(blob);
    expect(paintsAtEncode).toBeGreaterThan(0);
    expect(encoded).toBe(s.picture);
  });

  it('R19 pointer positions use the stage rect read at pointer down, not one read on each move', () => {
    const s = open();
    s.down(at(5, 5));
    boundary.rect = { ...STAGE_RECT, left: STAGE_RECT.left + 40, top: STAGE_RECT.top + 40 };
    s.move(at(10, 5));
    s.up(at(10, 5));
    for (let x = 5; x <= 10; x += 1) expect(s.pixel(x, 5)).toBe(RED);
    expect(s.painted()).toBe(6);
  });

  it('R19 a paint drag and its frames wrap no new picture ImageData; a crop wraps exactly one', () => {
    const s = open(PAINT, 200);
    const wraps = () => boundary.imageDatas.filter((image) => image.data === s.doc.raster.bytes).length;
    boundary.imageDatas = [];
    s.down(at(5, 5));
    for (let i = 1; i <= 20; i += 1) { s.move(at(5 + i, 5)); runFrames(); }
    s.up(at(25, 5));
    runFrames();
    expect(wraps()).toBe(0);
    expect(boundary.imageDatas.filter((image) => image.width >= 200 || image.height >= 200)).toEqual([]);

    s.rerender({ settings: RECT });
    s.drag([2, 2], [30, 30]);
    runFrames();
    boundary.imageDatas = [];
    s.handle().run('crop');
    runFrames();
    expect(wraps()).toBe(1);
  });
});
