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
