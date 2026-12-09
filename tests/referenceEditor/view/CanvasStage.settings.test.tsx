// @vitest-environment jsdom
// The brush ring per tool, what a re-render changes (and does not), and unmount. View and strokes: CanvasStage.behaviour.test.tsx.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EditDocument } from '../../../src/referenceEditor/document/EditDocument';
import { createRaster } from '../../../src/referenceEditor/model/raster';
import { at, boundary, FITTED, GREEN, installStageFakes, openStage as open, PAINT, RECT, RED, removeStageFakes, runFrames, SELECT_BRUSH, WHITE } from './stageFixture';

beforeEach(installStageFakes);
afterEach(removeStageFakes);

describe('CanvasStage brush ring and Shift-move per tool (reference-editor R6)', () => {
  it.each([
    ['paint', true],
    ['selectBrush', true],
    ['selectRect', false],
  ] as const)('R6 with %s the ring is shown and Shift-move resizes: %s', (tool, brushed) => {
    const s = open({ tool, colour: RED, brushSize: 24 });
    s.move(at(10, 10));
    expect(s.ghost.hidden).toBe(!brushed);
    s.move(at(25, 10), true);
    expect(s.first.onBrushSize.mock.calls.length).toBe(brushed ? 1 : 0);
    expect(s.painted()).toBe(0);
  });

  it('R6 the ring has the brush diameter, follows zoom, and is hidden when the pointer leaves', () => {
    const s = open({ ...PAINT, brushSize: 6 });
    expect(s.ghost.hidden).toBe(true);
    s.move(at(10, 5));
    expect(s.ring()).toEqual({ x: 16 + 10.5 * 4, y: 16 + 5.5 * 4, diameter: 24 });
    s.handle().zoom(2);
    expect(s.ring().diameter).toBe(48);
    s.pointer('pointerleave', at(10, 5));
    expect(s.ghost.hidden).toBe(true);
  });

  it('R6 the ring follows a new tool or size at once, without a pointer move', () => {
    const s = open({ ...PAINT, brushSize: 6 });
    s.move(at(10, 5));
    s.rerender({ settings: { ...PAINT, brushSize: 10 } });
    expect(s.ring().diameter).toBe(40);
    s.rerender({ settings: { ...RECT, brushSize: 10 } });
    expect(s.ghost.hidden).toBe(true);
    s.rerender({ settings: { ...PAINT, brushSize: 10 } });
    expect(s.ghost.hidden).toBe(false);
  });

  it('R6 the ring is hidden while Space is held and while panning', () => {
    const s = open();
    s.move(at(10, 5));
    s.space('keydown');
    expect(s.ghost.hidden).toBe(true);
    s.space('keyup');
    expect(s.ghost.hidden).toBe(false);
    s.down(at(10, 5), 1);
    s.move(at(12, 5));
    expect(s.ghost.hidden).toBe(true);
    s.up();
    s.move(at(12, 5));
    expect(s.ghost.hidden).toBe(false);
  });

  it('R6 small Shift-moves are not lost to rounding', () => {
    const s = open({ ...PAINT, brushSize: 24 });
    const start = at(10, 10);
    s.move(start);
    for (let i = 1; i <= 4; i += 1) {
      s.move({ ...start, clientX: start.clientX + i }, true);
      s.rerender({ settings: { ...PAINT, brushSize: s.first.onBrushSize.mock.lastCall![0] } });
    }
    expect(s.first.onBrushSize.mock.lastCall![0]).toBe(Math.round(24 + (255 * 4) / 600));
  });
});

describe('CanvasStage settings, rebinding and unmount (reference-editor R4, R5, R6, R7, R8, R10, R12, R15)', () => {
  it('R7 R8 a drag uses the tool and colour of the latest render', () => {
    const s = open();
    s.rerender({ settings: { ...PAINT, colour: GREEN } });
    s.drag([5, 5], [5, 5]);
    expect(s.pixel(5, 5)).toBe(GREEN);
    s.rerender({ settings: { ...SELECT_BRUSH, colour: GREEN } });
    s.drag([9, 9], [9, 9]);
    expect(s.pixel(9, 9)).toBe(WHITE);
    expect(s.selected()).toBe(1);
  });

  it('R12 handle.run(fill) uses the colour of the latest render', () => {
    const s = open(RECT);
    s.drag([4, 6], [5, 6]);
    s.rerender({ settings: { ...RECT, colour: GREEN } });
    s.handle().run('fill');
    expect(s.pixel(4, 6)).toBe(GREEN);
    expect(s.painted()).toBe(2);
  });

  it('R6 events call the callbacks of the latest render', () => {
    const s = open();
    const next = s.rerender(s.callbacks());
    s.drag([5, 5], [5, 5]);
    s.press(']');
    s.move(at(10, 10));
    s.move(at(25, 10), true);
    expect(next.onChanged).toHaveBeenCalled();
    expect(next.onBrushStep).toHaveBeenCalledWith(1);
    expect(next.onBrushSize).toHaveBeenCalled();
    for (const old of [s.first.onChanged, s.first.onBrushStep, s.first.onBrushSize]) expect(old).not.toHaveBeenCalled();
  });

  it('R5 R10 a settings change neither rebinds the stage nor refits: handle, view and a drag in progress survive', () => {
    const s = open();
    const handle = s.handle();
    s.handle().zoom(2);
    const zoomed = s.picture.style.transform;
    const observed = boundary.resize;
    s.rerender({ settings: { ...PAINT, brushSize: 3, colour: GREEN }, ...s.callbacks() });
    expect(s.handleRef.current).toBe(handle);
    expect(boundary.resize).toBe(observed);
    expect(boundary.disconnect).not.toHaveBeenCalled();
    expect(s.picture.style.transform).toBe(zoomed);

    s.down(at(5, 5));
    s.rerender({ settings: PAINT });
    expect(s.handle().accepts('apply')).toBe(false);
    s.up();
    expect(s.picture.style.transform).toBe(zoomed);
  });

  it('R4 a new document rebinds: a new handle, a refit, and strokes go to the new picture only', () => {
    const s = open();
    const handle = s.handle();
    s.handle().zoom(2);
    const other = EditDocument.create(createRaster(64, 64));
    s.rerender({ doc: other });
    expect(s.handleRef.current).not.toBe(handle);
    expect(s.picture.style.transform).toBe(FITTED);
    s.drag([5, 5], [5, 5]);
    expect(other.raster.words[5 * 64 + 5]).toBe(RED);
    expect(s.painted()).toBe(0);
  });

  it('R15 after unmount no event reaches the stage, the observer is off, the pending frame is dropped and the handle is cleared', () => {
    const s = open();
    s.drag([0, 0], [0, 0]);
    s.move(at(10, 10));
    expect(boundary.frames.size).toBe(1);
    const transform = s.picture.style.transform;
    s.view.unmount();
    expect(boundary.disconnect).toHaveBeenCalled();
    expect(boundary.frames.size).toBe(0);
    expect(s.handleRef.current).toBeNull();

    boundary.context.putImageData.mockClear();
    const callbacks = [s.first.onChanged, s.first.onBrushStep, s.first.onBrushSize];
    for (const fake of callbacks) fake.mockClear();
    const bytes = s.doc.raster.bytes.slice();
    s.pointer('pointerleave', at(1, 1));
    s.drag([5, 5], [10, 5]);
    s.move(at(20, 20), true);
    s.pointer('pointercancel', at(1, 1));
    expect(s.wheel(-100, at(10, 10)).defaultPrevented).toBe(false);
    expect(s.pointer('contextmenu', at(1, 1)).defaultPrevented).toBe(false);
    expect(s.press('z', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(s.press(']').defaultPrevented).toBe(false);
    expect(s.space('keydown').defaultPrevented).toBe(false);
    s.space('keyup');
    window.dispatchEvent(new Event('blur'));
    runFrames();
    expect(s.doc.raster.bytes).toEqual(bytes);
    expect(s.picture.style.transform).toBe(transform);
    expect(s.ghost.hidden).toBe(false);
    expect(boundary.context.putImageData).not.toHaveBeenCalled();
    for (const fake of callbacks) expect(fake).not.toHaveBeenCalled();
  });

  it('R15 unmount leaves a newer handle in place', () => {
    const s = open();
    const newer = { ...s.handle() };
    s.handleRef.current = newer;
    s.view.unmount();
    expect(s.handleRef.current).toBe(newer);
  });
});
