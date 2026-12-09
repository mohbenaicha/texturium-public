// Engine R68: reads a half-float RGBA render target back without blocking the thread for a frame. The GPU is asked once, at
// once, into a buffer of its own; when it has the pixels they are brought across in bands, one task each, because one copy of
// a whole large layer takes longer than a frame. Pixels that cannot wait are read straight from that buffer (R70).
import type { WebGLRenderer, WebGLRenderTarget } from 'three';

const BAND_ROWS = 256; // about 3 MiB at the largest brush map
const WAIT_MS = 4;

const later = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export interface RectCopy {
  arrived: Promise<Uint16Array>; // all the pixels, rows from the bottom
  // All the pixels before returning, in one read: it blocks until the GPU has them. Throws when they cannot be had.
  now(): Uint16Array;
}

// A lost context answers reads with nothing and no error: that must never pass for pixels (R70).
export function assertContextAlive(gl: Pick<WebGL2RenderingContext, 'isContextLost'>): void {
  if (gl.isContextLost()) throw new Error('The graphics context is lost.');
}

// The pixels are those of the target when this is called; rows from the bottom. The target may be freed once the answer is in.
export function readTargetInBands(renderer: WebGLRenderer, target: WebGLRenderTarget, width: number, height: number): RectCopy {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const pixels = new Uint16Array(width * height * 4);
  const perRow = width * 4;
  const buffer = gl.createBuffer();
  const previousTarget = renderer.getRenderTarget();
  const previousLayer = renderer.getActiveCubeFace();
  const previousMip = renderer.getActiveMipmapLevel();
  renderer.setRenderTarget(target);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
  gl.bufferData(gl.PIXEL_PACK_BUFFER, pixels.byteLength, gl.STREAM_READ);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.HALF_FLOAT, 0);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); // while it stays bound every other read of the GPU fails
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!;
  gl.flush();
  renderer.setRenderTarget(previousTarget, previousLayer, previousMip);

  let state: 'waiting' | 'in' | 'failed' = 'waiting';
  const copyRows = (first: number, count: number): void => {
    assertContextAlive(gl);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, first * perRow * pixels.BYTES_PER_ELEMENT, pixels, first * perRow, count * perRow);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  };

  const bringAcross = async (): Promise<Uint16Array> => {
    try {
      for (;;) {
        await later(WAIT_MS);
        assertContextAlive(gl); // a lost context may never signal the fence
        const answer = gl.clientWaitSync(fence, 0, 0);
        if (answer === gl.WAIT_FAILED) throw new Error('The GPU did not deliver the pixels.');
        if (answer !== gl.TIMEOUT_EXPIRED) break;
      }
      for (let row = 0; row < height && state === 'waiting'; row += BAND_ROWS) {
        if (row > 0) await later(0);
        if (state === 'waiting') copyRows(row, Math.min(BAND_ROWS, height - row)); // now() may have taken it all meanwhile
      }
      state = 'in';
      return pixels;
    } catch (error) {
      state = 'failed';
      throw error;
    } finally {
      gl.deleteSync(fence);
      gl.deleteBuffer(buffer);
    }
  };

  return {
    arrived: bringAcross(),
    now() {
      if (state === 'failed') throw new Error('The GPU did not deliver the pixels.');
      if (state === 'waiting') {
        copyRows(0, height);
        state = 'in';
      }
      return pixels;
    },
  };
}
