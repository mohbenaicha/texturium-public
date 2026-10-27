import type { UvLayout } from './readUvLayout';
import { createUvCanvasRenderer } from './uvCanvasRenderer';
import { createUvLineRenderer } from './uvLineRenderer';
import type { UvView } from './uvView';

// Draws the UV layout's lines into a canvas for a view of its frame.
export interface UvRenderer {
  draw(view: UvView, frameSide: number, colour: string): void; // colour is a computed CSS colour; the canvas's pixel size is its width and height
  dispose(): void;
}

// The graphics card draws the lines when WebGL is there (zooming and dragging cost the same for any model), the 2D canvas otherwise. `invalidate` asks for a new draw after a lost WebGL context is restored.
export function createUvRenderer(canvas: HTMLCanvasElement, layout: UvLayout, invalidate: () => void): UvRenderer | null {
  return createUvLineRenderer(canvas, layout, invalidate) ?? createUvCanvasRenderer(canvas, layout);
}
