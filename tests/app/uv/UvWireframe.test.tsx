// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UvLayout } from '../../../src/app/uv/readUvLayout';
import { UvWireframe } from '../../../src/app/uv/UvWireframe';

const context = { clearRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(), stroke: vi.fn(), strokeStyle: '', lineWidth: 0 };

beforeEach(() => {
  Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true, writable: true });
  Object.values(context).forEach((member) => typeof member === 'function' && (member as ReturnType<typeof vi.fn>).mockClear());
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// Two triangles over the unit square: (0,0)-(1,0)-(0,1) and (1,0)-(1,1)-(0,1).
const square: UvLayout = { hasUvs: true, uvs: [0, 0, 1, 0, 1, 1, 0, 1], indices: [0, 1, 3, 1, 2, 3], overlap: null };
const canvas = (): HTMLCanvasElement => screen.getByRole('img', { name: 'UV layout' }) as HTMLCanvasElement;

describe('UvWireframe', () => {
  it('R7 the canvas is 260 CSS pixels wide at 100% and grows with the zoom, square', () => {
    const { rerender } = render(<UvWireframe layout={square} zoom={100} />);
    expect(canvas().style.width).toBe('260px');
    expect(canvas().style.height).toBe('260px');
    rerender(<UvWireframe layout={square} zoom={200} />);
    expect(canvas().style.width).toBe('520px');
    expect(canvas().width).toBe(520);
  });

  it('R7 on a denser screen the canvas holds more pixels than its CSS size, so lines stay sharp', () => {
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true, writable: true });
    render(<UvWireframe layout={square} zoom={100} />);
    expect(canvas().width).toBe(520);
    expect(canvas().style.width).toBe('260px');
  });

  it('R7 a very large zoom never makes the canvas bigger than 4096 pixels', () => {
    render(<UvWireframe layout={square} zoom={2000} />);
    expect(canvas().width).toBe(4096);
    expect(canvas().height).toBe(4096);
  });

  it('R7 every triangle is outlined, with v pointing up the canvas', () => {
    render(<UvWireframe layout={square} zoom={100} />);
    expect(context.moveTo.mock.calls).toEqual([[0, 260], [260, 260]]);
    expect(context.lineTo.mock.calls).toEqual([[260, 260], [0, 0], [260, 0], [0, 0]]);
    expect(context.closePath).toHaveBeenCalledTimes(2);
    expect(context.stroke).toHaveBeenCalledOnce();
  });

  it('R7 a trailing index pair that does not make a triangle is ignored', () => {
    render(<UvWireframe layout={{ ...square, indices: [0, 1, 3, 1, 2] }} zoom={100} />);
    expect(context.moveTo).toHaveBeenCalledTimes(1);
  });

  it('R7 changing the zoom clears and redraws at the new size', () => {
    const { rerender } = render(<UvWireframe layout={square} zoom={100} />);
    rerender(<UvWireframe layout={square} zoom={50} />);
    expect(context.clearRect).toHaveBeenLastCalledWith(0, 0, 130, 130);
    expect(context.moveTo).toHaveBeenLastCalledWith(130, 130);
  });
});
