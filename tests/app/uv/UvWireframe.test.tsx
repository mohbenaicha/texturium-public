// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UvLayout } from '../../../src/app/uv/readUvLayout';
import { UvWireframe } from '../../../src/app/uv/UvWireframe';

const context = { clearRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(), stroke: vi.fn(), strokeStyle: '', lineWidth: 0 };
let frameCallbacks: FrameRequestCallback[] = [];

// Animation frames run only when a test says so, so "drawn at most once per frame" can be counted.
function runFrame(): void {
  const due = frameCallbacks;
  frameCallbacks = [];
  due.forEach((callback) => callback(0));
}

beforeEach(() => {
  Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true, writable: true });
  Object.values(context).forEach((member) => typeof member === 'function' && (member as ReturnType<typeof vi.fn>).mockClear());
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
  frameCallbacks = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frameCallbacks.push(callback));
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// Two triangles over the unit square: (0,0)-(1,0)-(0,1) and (1,0)-(1,1)-(0,1).
const square: UvLayout = { hasUvs: true, uvs: [0, 0, 1, 0, 1, 1, 0, 1], indices: [0, 1, 3, 1, 2, 3], overlap: null };
const canvas = (): HTMLCanvasElement => screen.getByRole('img', { name: 'UV layout' }) as HTMLCanvasElement;
const frame = (): HTMLElement => screen.getByTestId('uv-frame');
const firstMove = (): number[] => context.moveTo.mock.calls[0] as number[];
const lastFirstMove = (): number[] => context.moveTo.mock.calls[context.moveTo.mock.calls.length - 2] as number[]; // each draw has two triangles: the first one's start

describe('UvWireframe frame', () => {
  it('viewport-layout R7 the canvas is the size of the frame and does not grow with the zoom', () => {
    const { rerender } = render(<UvWireframe layout={square} zoom={100} onZoomChange={() => undefined} />);
    expect(canvas().width).toBe(260);
    expect(canvas().height).toBe(260);
    rerender(<UvWireframe layout={square} zoom={400} onZoomChange={() => undefined} />);
    expect(canvas().width).toBe(260);
    expect(canvas().height).toBe(260);
  });

  it('viewport-layout R7 on a denser screen the canvas holds more pixels than the frame, never more than 4096', () => {
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true, writable: true });
    const { unmount } = render(<UvWireframe layout={square} zoom={100} onZoomChange={() => undefined} />);
    expect(canvas().width).toBe(520);
    unmount();
    Object.defineProperty(window, 'devicePixelRatio', { value: 40, configurable: true, writable: true });
    render(<UvWireframe layout={square} zoom={100} onZoomChange={() => undefined} />);
    expect(canvas().width).toBe(4096);
  });

  it('viewport-layout R7 every triangle is outlined in one stroke, v pointing up the canvas', () => {
    render(<UvWireframe layout={square} zoom={100} onZoomChange={() => undefined} />);
    expect(context.moveTo.mock.calls).toEqual([[0, 260], [260, 260]]);
    expect(context.lineTo.mock.calls).toEqual([[260, 260], [0, 0], [260, 0], [0, 0]]);
    expect(context.closePath).toHaveBeenCalledTimes(2);
    expect(context.stroke).toHaveBeenCalledOnce();
  });

  it('viewport-layout R7 the lines take the text colour the CSS gives the canvas, not the canvas default', () => {
    document.body.style.color = 'rgb(150, 146, 138)';
    render(<UvWireframe layout={square} zoom={100} onZoomChange={() => undefined} />);
    expect(context.strokeStyle).toBe('rgb(150, 146, 138)');
    document.body.style.color = '';
  });

  it('viewport-layout R7 a trailing index pair that does not make a triangle is ignored', () => {
    render(<UvWireframe layout={{ ...square, indices: [0, 1, 3, 1, 2] }} zoom={100} onZoomChange={() => undefined} />);
    expect(context.moveTo).toHaveBeenCalledTimes(1);
  });

  it('viewport-layout R7 a zoom from the slider scales the picture about the centre of the frame', () => {
    const { rerender } = render(<UvWireframe layout={square} zoom={100} onZoomChange={() => undefined} />);
    rerender(<UvWireframe layout={square} zoom={200} onZoomChange={() => undefined} />);
    runFrame();
    // 520 px picture centred in a 260 px frame: the picture starts at -130
    expect(lastFirstMove()).toEqual([-130, 390]);
    expect(context.clearRect).toHaveBeenLastCalledWith(0, 0, 260, 260);
  });
});

describe('UvWireframe 2D drawing without WebGL', () => {
  it('viewport-layout R7 triangles wholly outside the frame are not drawn', () => {
    // far apart: one triangle in the lower-left corner of the unit square, one in the upper-right
    const apart: UvLayout = { hasUvs: true, uvs: [0, 0, 0.1, 0, 0, 0.1, 0.9, 0.9, 1, 0.9, 0.9, 1], indices: [0, 1, 2, 3, 4, 5], overlap: null };
    const { rerender } = render(<UvWireframe layout={apart} zoom={100} onZoomChange={() => undefined} />);
    expect(context.moveTo).toHaveBeenCalledTimes(2);
    context.moveTo.mockClear();
    rerender(<UvWireframe layout={apart} zoom={800} onZoomChange={() => undefined} />); // centred: only the middle of the picture is in view
    runFrame();
    expect(context.moveTo).not.toHaveBeenCalled();
  });

  it('viewport-layout R7 a big layout is stroked in batches, not as one path', () => {
    const triangles = 5000;
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let t = 0; t < triangles; t += 1) {
      const u = (t % 100) / 100;
      const v = Math.floor(t / 100) / 50;
      uvs.push(u, v, u + 0.005, v, u, v + 0.005);
      indices.push(3 * t, 3 * t + 1, 3 * t + 2);
    }
    render(<UvWireframe layout={{ hasUvs: true, uvs, indices, overlap: null }} zoom={100} onZoomChange={() => undefined} />);
    expect(context.moveTo).toHaveBeenCalledTimes(triangles);
    expect(context.stroke.mock.calls.length).toBeGreaterThan(1);
    expect(context.stroke.mock.calls.length).toBeLessThanOrEqual(10);
  });
});

describe('UvWireframe zoom coming back from the store', () => {
  it('viewport-layout R7 a stale zoom arriving while the wheel is turning does not move the picture', () => {
    const { rerender } = render(<UvWireframe layout={square} zoom={100} onZoomChange={() => undefined} />);
    fireEvent.wheel(frame(), { deltaY: -100, clientX: 130, clientY: 130 }); // 116
    fireEvent.wheel(frame(), { deltaY: -100, clientX: 130, clientY: 130 }); // 135
    runFrame();
    const zoomed = lastFirstMove();
    context.moveTo.mockClear();
    rerender(<UvWireframe layout={square} zoom={116} onZoomChange={() => undefined} />); // the first report arrives late
    runFrame();
    expect(context.moveTo).not.toHaveBeenCalled();
    expect(zoomed[0]).toBeLessThan(0);
  });

  it('viewport-layout R7 a zoom from the slider is followed once the wheel has been still', () => {
    vi.useFakeTimers({ toFake: ['performance', 'Date'] });
    const { rerender } = render(<UvWireframe layout={square} zoom={100} onZoomChange={() => undefined} />);
    fireEvent.wheel(frame(), { deltaY: -100, clientX: 130, clientY: 130 });
    vi.advanceTimersByTime(1000);
    context.moveTo.mockClear();
    rerender(<UvWireframe layout={square} zoom={300} onZoomChange={() => undefined} />);
    runFrame();
    expect(context.moveTo).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('viewport-layout R7 a slider zoom just after the wheel is followed once the wheel has settled, not dropped', () => {
    vi.useFakeTimers({ toFake: ['performance', 'Date', 'setTimeout', 'clearTimeout'] });
    const { rerender } = render(<UvWireframe layout={square} zoom={100} onZoomChange={() => undefined} />);
    fireEvent.wheel(frame(), { deltaY: -100, clientX: 130, clientY: 130 }); // 116
    vi.advanceTimersByTime(100);
    rerender(<UvWireframe layout={square} zoom={300} onZoomChange={() => undefined} />);
    runFrame();
    context.moveTo.mockClear();
    vi.advanceTimersByTime(400);
    runFrame();
    const centred = 260 * (1 - 3) / 2; // a 300% picture centred in the frame starts at -260
    expect(lastFirstMove()[0]).toBeCloseTo(centred, 5);
    vi.useRealTimers();
  });
});

describe('UvWireframe wheel', () => {
  it('viewport-layout R7 the wheel zooms in smoothly and reports the whole percent', () => {
    const onZoomChange = vi.fn();
    render(<UvWireframe layout={square} zoom={100} onZoomChange={onZoomChange} />);
    fireEvent.wheel(frame(), { deltaY: -100, clientX: 130, clientY: 130 });
    expect(onZoomChange).toHaveBeenCalledWith(116);
  });

  it('viewport-layout R7 the wheel zooms toward the pointer, keeping the picture point under it still', () => {
    render(<UvWireframe layout={square} zoom={100} onZoomChange={() => undefined} />);
    context.moveTo.mockClear();
    fireEvent.wheel(frame(), { deltaY: -100, clientX: 260, clientY: 0 }); // the top-right corner of the frame
    runFrame();
    const scale = 260 * Math.exp(0.15);
    // the top-right corner of the picture (u=1, v=1) stays at the top-right corner of the frame
    const [x] = context.moveTo.mock.calls[1] as number[]; // the second triangle starts at uv (1,0): bottom-right
    expect(x).toBeCloseTo(260, 5);
    const [, y] = firstMove();
    expect(y).toBeCloseTo(scale, 5); // uv (0,0) is one picture-height below the frame's top
  });

  it('viewport-layout R7 the zoom stays between 100 and 800 percent', () => {
    const onZoomChange = vi.fn();
    const { unmount } = render(<UvWireframe layout={square} zoom={100} onZoomChange={onZoomChange} />);
    fireEvent.wheel(frame(), { deltaY: 400, clientX: 10, clientY: 10 }); // out, at the minimum
    expect(onZoomChange).not.toHaveBeenCalled();
    unmount();
    render(<UvWireframe layout={square} zoom={800} onZoomChange={onZoomChange} />);
    fireEvent.wheel(frame(), { deltaY: -400, clientX: 10, clientY: 10 }); // in, at the maximum
    expect(onZoomChange).not.toHaveBeenCalled();
  });

  it('viewport-layout R7 the wheel does not scroll the page', () => {
    render(<UvWireframe layout={square} zoom={100} onZoomChange={() => undefined} />);
    const proceeded = fireEvent.wheel(frame(), { deltaY: -100, clientX: 1, clientY: 1 });
    expect(proceeded).toBe(false);
  });

  it('viewport-layout R7 many wheel steps in one frame are drawn once', () => {
    render(<UvWireframe layout={square} zoom={100} onZoomChange={() => undefined} />);
    context.stroke.mockClear();
    for (let step = 0; step < 6; step += 1) fireEvent.wheel(frame(), { deltaY: -100, clientX: 130, clientY: 130 });
    expect(context.stroke).not.toHaveBeenCalled();
    runFrame();
    expect(context.stroke).toHaveBeenCalledOnce();
    runFrame();
    expect(context.stroke).toHaveBeenCalledOnce();
  });
});

describe('UvWireframe drag', () => {
  const zoomedIn = () => render(<UvWireframe layout={square} zoom={200} onZoomChange={() => undefined} />);

  it('viewport-layout R7 dragging with the left button pans the picture with the pointer', () => {
    zoomedIn();
    context.moveTo.mockClear();
    fireEvent.pointerDown(frame(), { clientX: 100, clientY: 100, pointerId: 1, button: 0 });
    fireEvent.pointerMove(frame(), { clientX: 150, clientY: 130, pointerId: 1 });
    runFrame();
    expect(lastFirstMove()).toEqual([-80, 420]); // started at (-130, -130), moved by (+50, +30)
  });

  it('viewport-layout R7 dragging with the middle button pans too', () => {
    zoomedIn();
    context.moveTo.mockClear();
    fireEvent.pointerDown(frame(), { clientX: 100, clientY: 100, pointerId: 1, button: 1 });
    fireEvent.pointerMove(frame(), { clientX: 90, clientY: 100, pointerId: 1 });
    runFrame();
    expect(lastFirstMove()).toEqual([-140, 390]);
  });

  it('viewport-layout R7 the picture cannot be dragged out of the frame', () => {
    zoomedIn();
    context.moveTo.mockClear();
    fireEvent.pointerDown(frame(), { clientX: 0, clientY: 0, pointerId: 1, button: 0 });
    fireEvent.pointerMove(frame(), { clientX: 900, clientY: 900, pointerId: 1 });
    runFrame();
    expect(lastFirstMove()).toEqual([0, 520]); // the picture's top-left corner sits at the frame's top-left corner
    fireEvent.pointerMove(frame(), { clientX: -900, clientY: -900, pointerId: 1 });
    runFrame();
    expect(lastFirstMove()).toEqual([-260, 260]); // its bottom-right corner sits at the frame's bottom-right corner
  });

  it('viewport-layout R7 at 100 percent there is nothing to pan', () => {
    render(<UvWireframe layout={square} zoom={100} onZoomChange={() => undefined} />);
    context.moveTo.mockClear();
    fireEvent.pointerDown(frame(), { clientX: 10, clientY: 10, pointerId: 1, button: 0 });
    fireEvent.pointerMove(frame(), { clientX: 60, clientY: 60, pointerId: 1 });
    runFrame();
    expect(context.moveTo).not.toHaveBeenCalled();
  });

  it('viewport-layout R7 moving without a button held, or after release, pans nothing', () => {
    zoomedIn();
    context.moveTo.mockClear();
    fireEvent.pointerMove(frame(), { clientX: 50, clientY: 50, pointerId: 1 });
    fireEvent.pointerDown(frame(), { clientX: 10, clientY: 10, pointerId: 1, button: 0 });
    fireEvent.pointerUp(frame(), { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(frame(), { clientX: 90, clientY: 90, pointerId: 1 });
    runFrame();
    expect(context.moveTo).not.toHaveBeenCalled();
  });

  it('viewport-layout R7 many pointer moves in one frame are drawn once', () => {
    zoomedIn();
    context.stroke.mockClear();
    fireEvent.pointerDown(frame(), { clientX: 100, clientY: 100, pointerId: 1, button: 0 });
    for (let step = 1; step <= 8; step += 1) fireEvent.pointerMove(frame(), { clientX: 100 + step, clientY: 100, pointerId: 1 });
    expect(context.stroke).not.toHaveBeenCalled();
    runFrame();
    expect(context.stroke).toHaveBeenCalledOnce();
  });

  it('viewport-layout R7 a double-click returns to 100 percent, fitted', () => {
    const onZoomChange = vi.fn();
    render(<UvWireframe layout={square} zoom={400} onZoomChange={onZoomChange} />);
    context.moveTo.mockClear();
    fireEvent.doubleClick(frame());
    expect(onZoomChange).toHaveBeenCalledWith(100);
    runFrame();
    expect(lastFirstMove()).toEqual([0, 260]);
  });
});
