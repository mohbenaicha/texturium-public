// The jsdom boundary fakes and the mounted stage shared by the CanvasStage behaviour tests.
import { cleanup, render } from '@testing-library/react';
import { vi, type Mock } from 'vitest';
import { EditDocument } from '../../../src/referenceEditor/document/EditDocument';
import { createRaster } from '../../../src/referenceEditor/model/raster';
import type { EditorSettings } from '../../../src/referenceEditor/stroke/settings';
import { CanvasStage, type StageHandle } from '../../../src/referenceEditor/view/CanvasStage';

export const WHITE = 0xffffffff;
export const RED = 0xff0000ff;
export const GREEN = 0xff00ff00;
export const PAINT: EditorSettings = { tool: 'paint', colour: RED, brushSize: 1 };
export const RECT: EditorSettings = { ...PAINT, tool: 'selectRect' };
export const SELECT_BRUSH: EditorSettings = { ...PAINT, tool: 'selectBrush' };

/** A 64x64 picture in a 288x288 stage fits at scale 4 with its corner at (16, 16). */
export const STAGE_RECT = { left: 10, top: 20, width: 288, height: 288 };
export const FITTED = 'translate(16px, 16px) scale(4)';
/** Client position of the centre of image pixel (x, y) while the picture is fitted. */
export const at = (x: number, y: number) => ({ clientX: STAGE_RECT.left + 16 + x * 4 + 2, clientY: STAGE_RECT.top + 16 + y * 4 + 2 });

const fakeContext = () => ({ putImageData: vi.fn(), save: vi.fn(), restore: vi.fn(), strokeRect: vi.fn(), setLineDash: vi.fn() });

/** What the fakes saw; `installStageFakes` empties it before each test. */
export const boundary = {
  rect: STAGE_RECT,
  context: fakeContext(),
  imageDatas: [] as Array<{ data: Uint8ClampedArray; width: number; height: number }>,
  frames: new Map<number, FrameRequestCallback>(),
  resize: (() => undefined) as () => void,
  disconnect: vi.fn() as Mock<() => void>,
};

export function installStageFakes(): void {
  Object.assign(boundary, { rect: STAGE_RECT, context: fakeContext(), imageDatas: [], disconnect: vi.fn() });
  boundary.frames.clear();
  let frameId = 0;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(boundary.context as unknown as ReturnType<HTMLCanvasElement['getContext']>);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => boundary.rect as DOMRect);
  vi.stubGlobal('ImageData', class { constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) { boundary.imageDatas.push(this); } });
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { boundary.resize = callback; }
    observe() {}
    disconnect() { boundary.disconnect(); }
  });
  vi.stubGlobal('requestAnimationFrame', (work: FrameRequestCallback) => { boundary.frames.set((frameId += 1), work); return frameId; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { boundary.frames.delete(id); });
}

export function removeStageFakes(): void {
  cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
}

export function runFrames(): void {
  const pending = [...boundary.frames.values()];
  boundary.frames.clear();
  for (const work of pending) work(0);
}

export function openStage(initial: EditorSettings = PAINT, size = 64) {
  const doc = EditDocument.create(createRaster(size, size));
  const handleRef: { current: StageHandle | null } = { current: null };
  const callbacks = () => ({ onChanged: vi.fn(), onBrushStep: vi.fn<(direction: 1 | -1) => void>(), onBrushSize: vi.fn<(px: number) => void>() });
  let props = { doc, settings: initial, handleRef, ...callbacks() };
  const first = props;
  const view = render(<CanvasStage {...props} />);
  const find = <T extends HTMLElement>(selector: string): T => view.container.querySelector<T>(selector)!;
  const stage = find<HTMLDivElement>('.reference-editor__stage');
  const picture = find<HTMLCanvasElement>('.reference-editor__canvas');
  const overlay = find<HTMLCanvasElement>('.reference-editor__canvas--overlay');
  const ghost = find<HTMLDivElement>('.reference-editor__ghost');
  Object.assign(stage, { setPointerCapture: () => undefined, hasPointerCapture: () => false, releasePointerCapture: () => undefined });

  const pointer = (type: string, where: { clientX: number; clientY: number }, extra: { button?: number; shiftKey?: boolean } = {}): MouseEvent => {
    const event = new MouseEvent(type, { ...where, ...extra, cancelable: true });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    stage.dispatchEvent(event);
    return event;
  };
  const down = (where: { clientX: number; clientY: number }, button = 0) => pointer('pointerdown', where, { button });
  const move = (where: { clientX: number; clientY: number }, shiftKey = false) => pointer('pointermove', where, { shiftKey });
  const up = (where = at(0, 0)) => pointer('pointerup', where);
  const drag = (from: [number, number], to: [number, number]) => { down(at(...from)); move(at(...to)); up(at(...to)); };
  const key = (type: 'keydown' | 'keyup', init: KeyboardEventInit, target: EventTarget = window): KeyboardEvent => {
    const event = new KeyboardEvent(type, { ...init, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  };
  const press = (name: string, init: KeyboardEventInit = {}) => key('keydown', { key: name, ...init });
  const space = (type: 'keydown' | 'keyup', target?: EventTarget) => key(type, { key: ' ', code: 'Space' }, target);
  const wheel = (deltaY: number, where: { clientX: number; clientY: number }): WheelEvent => {
    const event = new WheelEvent('wheel', { deltaY, ...where, cancelable: true });
    stage.dispatchEvent(event);
    return event;
  };

  const handle = (): StageHandle => handleRef.current!;
  const rerender = (changes: Partial<typeof props>) => { props = { ...props, ...changes }; view.rerender(<CanvasStage {...props} />); return props; };
  const viewNow = () => {
    const [, x, y, scale] = /translate\((\S+)px, (\S+)px\) scale\((\S+)\)/.exec(picture.style.transform)!;
    return { x: Number(x), y: Number(y), scale: Number(scale) };
  };
  const ring = () => {
    const [, x, y] = /translate\((\S+)px, (\S+)px\)/.exec(ghost.style.transform)!;
    const diameter = Number.parseFloat(ghost.style.width);
    return { x: Number(x) + diameter / 2, y: Number(y) + diameter / 2, diameter };
  };
  const pixel = (x: number, y: number) => doc.raster.words[y * doc.raster.width + x];
  const painted = () => doc.raster.words.reduce((count, word) => count + (word === WHITE ? 0 : 1), 0);
  const selected = () => doc.mask.cells.reduce((count, cell) => count + cell, 0);

  return { doc, handleRef, handle, first, callbacks, view, stage, picture, overlay, ghost, rerender, pointer, down, move, up, drag, key, press, space, wheel, viewNow, ring, pixel, painted, selected };
}
