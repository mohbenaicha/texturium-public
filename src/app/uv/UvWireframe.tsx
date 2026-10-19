import { useEffect, useRef } from 'react';
import type { UvLayout } from './readUvLayout';
import { useDevicePixelRatio } from './useDevicePixelRatio';

export const UV_BASE_PX = 260; // the canvas's width at 100% zoom, in CSS pixels
const MAX_CANVAS_PX = 4096;

// The unit square of the UV layout with every triangle outlined (v points up). Line and background colours come from the CSS.
export function UvWireframe({ layout, zoom }: { layout: UvLayout; zoom: number }): React.JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null);
  const cssSize = (UV_BASE_PX * zoom) / 100;
  const ratio = useDevicePixelRatio();
  const pixels = Math.min(MAX_CANVAS_PX, Math.round(cssSize * ratio));

  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    const { uvs, indices } = layout;
    const at = (vertex: number): [number, number] => [uvs[2 * vertex]! * pixels, (1 - uvs[2 * vertex + 1]!) * pixels];
    context.clearRect(0, 0, pixels, pixels);
    context.beginPath();
    for (let t = 0; t + 2 < indices.length; t += 3) {
      const [ax, ay] = at(indices[t]!);
      const [bx, by] = at(indices[t + 1]!);
      const [cx, cy] = at(indices[t + 2]!);
      context.moveTo(ax, ay);
      context.lineTo(bx, by);
      context.lineTo(cx, cy);
      context.closePath();
    }
    context.strokeStyle = 'currentColor';
    context.lineWidth = Math.min(ratio, pixels / cssSize);
    context.stroke();
  }, [layout, pixels, ratio, cssSize]);

  return <canvas ref={canvas} className="uv-tab__canvas" width={pixels} height={pixels} style={{ width: cssSize, height: cssSize }} aria-label="UV layout" role="img" />;
}
