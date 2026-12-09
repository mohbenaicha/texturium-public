import { SRGBColorSpace, WebGLRenderTarget, type BufferGeometry, type WebGLRenderer } from 'three';
import { chooseGridStep, paintViewMarks } from '../../../viewMarks';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import { keepRendererState } from '../reproject/keepRendererState';
import type { RigCameraRecord } from '../rig/rigTypes';
import { createViewCamera } from '../rig/viewProjection';
import { SNAPSHOT_BACKGROUND, type SnapshotOptions } from './captureTypes';
import { describeMarkedViews } from './describeMarkedViews';
import { toCanvasSize } from './canvasSize';
import { measureLongestSide } from './measureLongestSide';
import { createTileStyle } from './styles/createTileStyle';
import type { CanvasSize, TilePlacement } from './layout/layoutTypes';

// R10: renders of the model in the one asked style (untextured grey when none is asked), one per camera, drawn into their atlas tiles on a uniform background.
// Returns top-down RGBA bytes (alpha is always 255).
export function renderGreySnapshots(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  cameras: RigCameraRecord[],
  placements: TilePlacement[],
  canvas: number | CanvasSize,
  hooks: ProgressHooks = {},
  options: SnapshotOptions = {},
): Result<Uint8ClampedArray> {
  const { width, height: canvasHeight } = toCanvasSize(canvas);
  if (renderer.getContext().isContextLost()) {
    return { ok: false, error: { code: 'context-lost', message: 'The graphics context was lost.' } };
  }
  const background = options.background ?? SNAPSHOT_BACKGROUND;
  const style = createTileStyle(options.style ?? { kind: 'grey' }, geometry);
  const target = new WebGLRenderTarget(width, canvasHeight, { depthBuffer: true, generateMipmaps: false, colorSpace: SRGBColorSpace });

  const bottomUp = new Uint8Array(width * canvasHeight * 4);
  let aborted = false;
  const leaveStyle = style.enter?.(); // changes the style's own scene only, never the renderer
  try {
    keepRendererState(renderer, () => {
      try {
        renderer.autoClear = false;
        renderer.setRenderTarget(target);
        target.scissorTest = false;
        target.viewport.set(0, 0, width, canvasHeight);
        // With view marks the background stays transparent, so the painter can tell it from the model.
        if (options.viewMarks) renderer.setClearColor(0x000000, 0);
        else renderer.setClearColor(background, 1);
        renderer.clear();
        target.scissorTest = true;
        for (let position = 0; position < placements.length; position += 1) {
          if (hooks.signal?.aborted) {
            aborted = true;
            break;
          }
          const placement = placements[position]!;
          const record = cameras[placement.cameraIndex]!;
          const { x, y, w, h } = placement.content;
          target.viewport.set(x, canvasHeight - y - h, w, h);
          target.scissor.copy(target.viewport);
          renderer.setRenderTarget(target); // three reads the target's viewport and scissor only when the target is set
          style.prepareTile?.(record);
          renderer.render(style.scene, createViewCamera(record, placement.window));
          hooks.onProgress?.({ phase: 'Rendering snapshots', fraction: (position + 1) / placements.length });
        }
        if (!aborted) renderer.readRenderTargetPixels(target, 0, 0, width, canvasHeight, bottomUp);
      } finally {
        leaveStyle?.(); // before the renderer state is put back
      }
    });
  } finally {
    target.dispose();
    style.dispose();
  }
  if (aborted) return { ok: false, error: { code: 'aborted', message: 'Capture was cancelled.' } };
  const pixels = flipRows(bottomUp, width, canvasHeight);
  style.paintOver?.(renderer, { cameras, placements, pixels, width, height: canvasHeight });
  if (options.viewMarks) {
    paintViewMarks(pixels, { width, height: canvasHeight }, describeMarkedViews(cameras, placements), { background, gridStep: chooseGridStep(measureLongestSide(geometry)) });
  }
  return { ok: true, value: pixels };
}

// WebGL reads rows from the bottom; images are stored from the top.
function flipRows(bottomUp: Uint8Array, width: number, height: number): Uint8ClampedArray {
  const rowBytes = width * 4;
  const topDown = new Uint8ClampedArray(bottomUp.length);
  for (let row = 0; row < height; row += 1) {
    topDown.set(bottomUp.subarray((height - 1 - row) * rowBytes, (height - row) * rowBytes), row * rowBytes);
  }
  return topDown;
}
