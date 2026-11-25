import { Mesh, MeshBasicMaterial, OrthographicCamera, PlaneGeometry, Scene, WebGLRenderer } from 'three';
import { createMaterialPictures } from '../../src/viewport/materialPictures';

export interface LiveTextureResult {
  ok: boolean;
  errorMessage?: string;
  steps: Array<{ what: string; pixel: number[]; glError: number }>;
}

async function solid(size: number, color: string): Promise<ImageBitmap> {
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext('2d')!;
  context.fillStyle = color;
  context.fillRect(0, 0, size, size);
  return createImageBitmap(canvas);
}

/** mask-bake-session R10 (and review F4): a picture shown through `set`, then replaced in place by a bitmap of the same size and by one of another size, on a real GL context. */
export async function liveTextureReplaceFixture(): Promise<LiveTextureResult> {
  const steps: LiveTextureResult['steps'] = [];
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 8;
    canvas.height = 8;
    const renderer = new WebGLRenderer({ canvas, preserveDrawingBuffer: true });
    renderer.setSize(8, 8, false);
    const material = new MeshBasicMaterial();
    const scene = new Scene();
    scene.add(new Mesh(new PlaneGeometry(2, 2), material));
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    camera.position.z = 2;
    const gl = renderer.getContext();
    const pictures = createMaterialPictures([material], () => undefined);
    const look = (what: string): void => {
      renderer.render(scene, camera);
      const pixel = new Uint8Array(4);
      gl.readPixels(4, 4, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      steps.push({ what, pixel: Array.from(pixel), glError: gl.getError() });
    };
    pictures.set(0, 'albedo', { id: 'live', bitmap: await solid(64, '#ff0000') });
    look('first, 64 px red');
    pictures.replaceBitmap('live', await solid(64, '#00ff00'));
    look('replaced, 64 px green');
    pictures.replaceBitmap('live', await solid(128, '#0000ff'));
    look('replaced by 128 px blue');
    pictures.replaceBitmap('live', await solid(128, '#ffff00'));
    look('replaced, 128 px yellow');
    renderer.dispose();
    return { ok: true, steps };
  } catch (error) {
    return { ok: false, errorMessage: error instanceof Error ? error.message : String(error), steps };
  }
}

export interface LivePatchResult {
  ok: boolean;
  errorMessage?: string;
  before: boolean; // patchRects before the picture was ever drawn
  corners: Record<string, number[]>; // after a patch of the bottom-left quadrant: red channel of four screen corners, minified (mips)
  wrongSize: boolean;
  unknown: boolean;
  glError: number;
}

/** mask-bake-session R10: grey rectangles written into a shown, minified picture on a real GL context: they show where they were put and nowhere else, the mips follow, the bad cases answer false. */
export async function liveTexturePatchFixture(): Promise<LivePatchResult> {
  const empty: LivePatchResult = { ok: false, before: true, corners: {}, wrongSize: true, unknown: true, glError: 0 };
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 8;
    canvas.height = 8;
    const renderer = new WebGLRenderer({ canvas, preserveDrawingBuffer: true });
    renderer.setSize(8, 8, false);
    const material = new MeshBasicMaterial();
    const scene = new Scene();
    scene.add(new Mesh(new PlaneGeometry(2, 2), material));
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    camera.position.z = 2;
    const gl = renderer.getContext();
    const pictures = createMaterialPictures([material], () => undefined);
    pictures.set(0, 'albedo', { id: 'live', bitmap: await solid(64, '#000000') });
    const rect = { x0: 0, y0: 0, x1: 32, y1: 32, bytes: new Uint8Array(32 * 32).fill(255) };
    const before = pictures.patchRects('live', 64, [rect], renderer);
    renderer.render(scene, camera); // now it is drawn
    const wrongSize = pictures.patchRects('live', 32, [rect], renderer);
    const unknown = pictures.patchRects('other', 64, [rect], renderer);
    const ok = pictures.patchRects('live', 64, [rect], renderer);
    renderer.render(scene, camera);
    const at = (x: number, y: number): number[] => {
      const pixel = new Uint8Array(4);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return Array.from(pixel);
    };
    // row 0 of the texture is the bottom of the plane, so the patch lights the bottom-left quadrant of the screen
    const corners = { bottomLeft: at(1, 1), bottomRight: at(6, 1), topLeft: at(1, 6), topRight: at(6, 6) };
    const glError = gl.getError();
    renderer.dispose();
    return { ...empty, ok, before, corners, wrongSize, unknown, glError };
  } catch (error) {
    return { ...empty, errorMessage: error instanceof Error ? error.message : String(error) };
  }
}
