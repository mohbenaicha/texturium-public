import type { UvLayout } from './readUvLayout';
import type { UvRenderer } from './uvRenderer';
import type { UvView } from './uvView';

const TRIANGLES_PER_STROKE = 2000; // a path of tens of thousands of segments is slow to stroke and can fail outright, so it is drawn in batches

// The 2D-canvas drawing of the UV lines, for when WebGL is not available: every triangle that touches the frame, outlined with v pointing up, in batches.
export function createUvCanvasRenderer(canvas: HTMLCanvasElement, { uvs, indices }: UvLayout): UvRenderer | null {
  const context = canvas.getContext('2d');
  if (!context) return null;
  return {
    draw(view: UvView, frameSide: number, colour: string): void {
      const pixels = canvas.width;
      const scale = pixels / frameSide; // device pixels per frame pixel
      const picture = ((frameSide * view.zoom) / 100) * scale;
      const left = view.x * scale;
      const top = view.y * scale;
      const x = (vertex: number): number => left + uvs[2 * vertex]! * picture;
      const y = (vertex: number): number => top + (1 - uvs[2 * vertex + 1]!) * picture;
      context.clearRect(0, 0, pixels, pixels);
      context.strokeStyle = colour;
      context.lineWidth = scale;
      context.beginPath();
      let batched = 0;
      for (let t = 0; t + 2 < indices.length; t += 3) {
        const a = indices[t]!;
        const b = indices[t + 1]!;
        const c = indices[t + 2]!;
        const [ax, ay, bx, by, cx, cy] = [x(a), y(a), x(b), y(b), x(c), y(c)];
        if (Math.max(ax, bx, cx) < 0 || Math.min(ax, bx, cx) > pixels || Math.max(ay, by, cy) < 0 || Math.min(ay, by, cy) > pixels) continue;
        context.moveTo(ax, ay);
        context.lineTo(bx, by);
        context.lineTo(cx, cy);
        context.closePath();
        batched += 1;
        if (batched === TRIANGLES_PER_STROKE) {
          context.stroke();
          context.beginPath();
          batched = 0;
        }
      }
      if (batched > 0) context.stroke();
    },
    dispose(): void {},
  };
}
