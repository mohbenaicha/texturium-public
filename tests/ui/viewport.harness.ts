import { BoxGeometry, Mesh, MeshBasicMaterial } from 'three';
import { createViewport } from '../../src/viewport';

// A viewport in a full-page container showing one red cube, with hooks the Playwright spec drives.
const container = document.getElementById('container')!;
const viewport = createViewport(container);
viewport.scene.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0xff0000 })));
viewport.invalidate();

const events: string[] = [];
viewport.on('context-lost', () => events.push('context-lost'));
viewport.on('context-restored', () => events.push('context-restored'));

// Counts every draw (three's own frame counter restarts when a context is restored).
let draws = 0;
const drawScene = viewport.renderer.render.bind(viewport.renderer);
viewport.renderer.render = (...args: Parameters<typeof drawScene>): void => {
  draws++;
  drawScene(...args);
};

function readCenterPixel(): number[] {
  const gl = viewport.renderer.getContext();
  viewport.renderer.render(viewport.scene, viewport.camera);
  const pixel = new Uint8Array(4);
  gl.readPixels(Math.floor(gl.drawingBufferWidth / 2), Math.floor(gl.drawingBufferHeight / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  return Array.from(pixel);
}

function loseContext(): void {
  viewport.renderer.extensions.get('WEBGL_lose_context').loseContext();
}

function restoreContext(): void {
  viewport.renderer.extensions.get('WEBGL_lose_context').restoreContext();
}

Object.assign(window, {
  viewportHarness: {
    viewport,
    container,
    events,
    readCenterPixel,
    loseContext,
    restoreContext,
    frames: (): number => draws,
    canvasSize: (): { width: number; height: number; cssWidth: number; cssHeight: number } => {
      const canvas = viewport.renderer.domElement;
      return { width: canvas.width, height: canvas.height, cssWidth: canvas.clientWidth, cssHeight: canvas.clientHeight };
    },
  },
});
