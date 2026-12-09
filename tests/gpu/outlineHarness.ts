import { WebGLRenderer } from 'three';
import { DEFAULT_SELECTION_OPTIONS, captureAtlas, chooseCameras, loadModel, type SnapshotOptions } from '../../src/projection/engine';

export interface OutlineComparison {
  errorMessage?: string;
  modelPixels: number;
  silhouettePixels: number;
  creasePixels: number;
  otherChangedPixels: number;
  changedBackgroundPixels: number;
}

async function readPixels(png: Blob): Promise<Uint8ClampedArray> {
  const bitmap = await createImageBitmap(png);
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
  context.drawImage(bitmap, 0, 0);
  return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
}

// Engine R10 outlines: the same atlas captured grey and with outlines, compared pixel by pixel.
export async function compareOutlineRender(fileName: string, atlasPx: number): Promise<OutlineComparison> {
  const counts: OutlineComparison = { modelPixels: 0, silhouettePixels: 0, creasePixels: 0, otherChangedPixels: 0, changedBackgroundPixels: 0 };
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    const loaded = await loadModel(await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer());
    if (!loaded.ok) return { ...counts, errorMessage: loaded.error.message };
    const selection = chooseCameras(renderer, loaded.value, DEFAULT_SELECTION_OPTIONS);
    if (!selection.ok) return { ...counts, errorMessage: selection.error.message };
    const capture = async (options: SnapshotOptions) => {
      const captured = await captureAtlas(renderer, loaded.value, selection.value, atlasPx, {}, options);
      if (!captured.ok) throw new Error(captured.error.message);
      return readPixels(captured.value.png);
    };
    const grey = await capture({});
    const lined = await capture({ style: { kind: 'outlines' } });
    const background = grey[0]!;
    for (let i = 0; i < grey.length; i += 4) {
      const changed = grey[i] !== lined[i] || grey[i + 1] !== lined[i + 1] || grey[i + 2] !== lined[i + 2];
      if (grey[i] === background && grey[i + 1] === background && grey[i + 2] === background) {
        if (changed) counts.changedBackgroundPixels += 1;
        continue;
      }
      counts.modelPixels += 1;
      if (!changed) continue;
      if (lined[i] === 0x00) counts.silhouettePixels += 1;
      else if (lined[i] === 0x28) counts.creasePixels += 1;
      else counts.otherChangedPixels += 1;
    }
    return counts;
  } finally {
    renderer.dispose();
  }
}
