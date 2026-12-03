// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SheetPreviewCanvas } from '../../../../src/generation/ui/custom/SheetPreviewCanvas';

afterEach(cleanup);

const preview = { aspect: 2, tiles: [{ camera: 3, x: 0, y: 0, w: 0.5, h: 1 }, { camera: null, x: 0.5, y: 0, w: 0.5, h: 1 }] };

describe('SheetPreviewCanvas', () => {
  it('custom R54 wraps each perspective, not an aux tile, with the host frame', () => {
    const frame = vi.fn((camera: number, picture: React.ReactNode) => <span data-testid={`framed-${camera}`}>{picture}</span>);
    render(<SheetPreviewCanvas preview={preview} snapshots={null} trims={null} frame={frame} />);
    expect(screen.getByTestId('framed-3').closest('[data-camera="3"]')).not.toBeNull();
    expect(frame).toHaveBeenCalledTimes(1);
  });

  it('custom R5 draws the tiles without a frame', () => {
    render(<SheetPreviewCanvas preview={preview} snapshots={null} trims={null} />);
    expect(screen.getByTestId('sheet-preview').children).toHaveLength(2);
  });
});
