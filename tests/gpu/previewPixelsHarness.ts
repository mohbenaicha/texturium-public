import { AmbientLight, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { createPreviewScene, type PreviewScene } from '../../src/materialgen/preview/scene/createPreviewScene';
import type { PreviewMaps } from '../../src/materialgen/preview/material/previewMaps';
import { DEFAULT_PREVIEW_PREFS, DEFAULT_PREVIEW_VALUES, type PreviewValues } from '../../src/materialgen/storage';
import type { PixelImage } from '../../src/materialgen/imageops/gpu/pixelFormats';

const SIZE = 64;

const solid = (channels: 1 | 3, ...texel: number[]): PixelImage => {
  const data = new Uint8Array(8 * 8 * channels);
  for (let i = 0; i < 64; i += 1) data.set(texel, i * channels);
  return { width: 8, height: 8, channels, data };
};

interface Rig {
  scene: PreviewScene;
  loseAndRestore(): Promise<{ wasLost: boolean; restored: boolean }>;
  pixel(x: number, y: number): [number, number, number];
  frame(): Uint8Array;
  dispose(): void;
}

function openRig(maps: PreviewMaps, values: PreviewValues = DEFAULT_PREVIEW_VALUES): Rig {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const renderer = new WebGLRenderer({ canvas, preserveDrawingBuffer: true });
  renderer.setSize(SIZE, SIZE, false);
  const scene3 = new Scene();
  scene3.add(new AmbientLight(0xffffff, 3)); // the shaded view needs some light to show anything
  const camera = new PerspectiveCamera(45, 1, 0.01, 100);
  const target = new Vector3();
  const rig = {
    perspective: camera,
    target,
    placeCamera(direction: Vector3, distance: number): void {
      camera.position.copy(target).addScaledVector(direction, distance);
      camera.lookAt(target);
      camera.updateMatrixWorld(true);
    },
  };
  const preview = createPreviewScene({ scene: scene3, rig, invalidate: () => undefined }, { ...DEFAULT_PREVIEW_PREFS, mesh: 'plane' }, values);
  preview.bind(maps);
  const gl = renderer.getContext();
  const frame = (): Uint8Array => {
    renderer.render(scene3, camera);
    const out = new Uint8Array(SIZE * SIZE * 4);
    gl.readPixels(0, 0, SIZE, SIZE, gl.RGBA, gl.UNSIGNED_BYTE, out);
    return out;
  };
  const eventOnce = (name: string): Promise<boolean> =>
    new Promise((resolve) => {
      canvas.addEventListener(name, () => resolve(true), { once: true });
      setTimeout(() => resolve(false), 3000);
    });
  return {
    scene: preview,
    async loseAndRestore() {
      const extension = gl.getExtension('WEBGL_lose_context');
      const lostEvent = eventOnce('webglcontextlost');
      extension?.loseContext();
      const wasLost = (await lostEvent) && gl.isContextLost();
      await new Promise<void>((resolve) => setTimeout(resolve, 0)); // the browser allows a restore only after the lost event has finished dispatching
      const restoredEvent = eventOnce('webglcontextrestored');
      extension?.restoreContext();
      return { wasLost, restored: await restoredEvent };
    },
    frame,
    pixel(x, y) {
      const out = frame();
      const at = (y * SIZE + x) * 4;
      return [out[at]!, out[at + 1]!, out[at + 2]!];
    },
    dispose() {
      preview.dispose();
      renderer.dispose();
    },
  };
}

const differs = (a: Uint8Array, b: Uint8Array): number => a.reduce((count, value, i) => count + (value === b[i] ? 0 : 1), 0);

/** Preview R12, R16, R52 pixel checks on a real GPU: flat views show the stored values, a missing height never displaces. */
export async function previewPixelsFixture(): Promise<Record<string, unknown>> {
  const middle = SIZE / 2;

  const rough = openRig({ rough: solid(1, 200) });
  rough.scene.setShading('rough');
  const roughFlat = rough.pixel(middle, middle);
  rough.dispose();

  const roughMissing = openRig({});
  roughMissing.scene.setShading('rough');
  const roughFallback = roughMissing.pixel(middle, middle);
  roughMissing.dispose();

  const normal = openRig({ normal: solid(3, 128, 128, 255) });
  normal.scene.setShading('normal');
  const normalFlat = normal.pixel(middle, middle);
  normal.dispose();

  const albedo = openRig({ albedo: solid(3, 200, 100, 50) });
  albedo.scene.setShading('albedo');
  const albedoFlat = albedo.pixel(middle, middle);
  albedo.dispose();

  const modest = openRig({ rough: solid(1, 200) }, { ...DEFAULT_PREVIEW_VALUES, heightScale: 0.02 });
  modest.scene.setShading('rough');
  const modestFrame = modest.frame();
  modest.dispose();
  const huge = openRig({ rough: solid(1, 200) }, { ...DEFAULT_PREVIEW_VALUES, heightScale: 0.5, heightLevel: 0, heightContrast: 3 });
  huge.scene.setShading('rough');
  const hugeFrame = huge.frame();
  huge.dispose();

  const raised = openRig({ rough: solid(1, 200), height: solid(1, 255) }, { ...DEFAULT_PREVIEW_VALUES, heightScale: 0.5 });
  raised.scene.setShading('rough');
  const raisedFrame = raised.frame();
  raised.dispose();

  const lost = openRig({ albedo: solid(3, 200, 100, 50) });
  lost.scene.setShading('albedo');
  const beforeLoss = lost.frame();
  const outcome = await lost.loseAndRestore();
  const afterRestore = outcome.restored ? lost.frame() : null;
  lost.dispose();

  // the lit shader with the mask patch compiles and draws the palette colour into the albedo (R18)
  const masked = openRig({ albedo: solid(3, 40, 40, 40), labels: solid(1, 0) });
  const litPlain = masked.pixel(middle, middle);
  masked.scene.setMaskOverlay({ on: true, opacity: 1, palette: [{ label: 0, hex: '#ff0000', name: 'Red' }] });
  const litMasked = masked.pixel(middle, middle);
  masked.scene.setMaskOverlay({ on: false, opacity: 1, palette: [{ label: 0, hex: '#ff0000', name: 'Red' }] });
  const litMaskedOff = masked.pixel(middle, middle);
  masked.dispose();

  return {
    litPlain,
    litMasked,
    litMaskedOff,
    contextWasLost: outcome.wasLost,
    contextLossChangedPixels: afterRestore === null ? -1 : differs(beforeLoss, afterRestore),
    roughFlat,
    roughFallback,
    normalFlat,
    albedoFlat,
    missingHeightChangedPixels: differs(modestFrame, hugeFrame),
    heightMovedPixels: differs(modestFrame, raisedFrame),
  };
}
