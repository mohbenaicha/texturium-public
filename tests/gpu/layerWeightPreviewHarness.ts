import { prepareInputs } from './sessionHarness';

const PREVIEW_PX = 64;

export interface LayerWeightPreviewSummary {
  errorCode?: string;
  width: number;
  height: number;
  greyOnly: boolean; // red = green = blue everywhere
  cornerBlack: boolean; // the corner of the square sees no model
  maxGrey: number; // some surface is seen by the layer
  meanLow: number; // mean grey with the layer's value dragged down
  meanHigh: number; // and dragged up
  otherLayerDiffers: boolean;
  materialValuesUnchanged: boolean; // the preview did not touch the live material's layer values
  snapshotUnchanged: boolean; // the cached snapshot object is the same one after the call
  memoryUnchangedMiB: boolean; // no ledger entry is left behind
  revisionStart: number;
  revisionAfterActive: number;
  revisionAfterDrag: number;
  revisionAfterUndo: number;
  revisionAfterRedo: number;
  revisionAfterReset: number;
  revisionAfterDebug: number;
  revisionAfterPreview: number;
  badLayerCode?: string;
  badSizeCode?: string;
  afterDisposeCode?: string;
}

async function readGrey(bitmap: ImageBitmap): Promise<{ pixels: Uint8ClampedArray; width: number; height: number }> {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d')!;
  context.drawImage(bitmap, 0, 0);
  return { pixels: context.getImageData(0, 0, bitmap.width, bitmap.height).data, width: bitmap.width, height: bitmap.height };
}

const meanRed = (pixels: Uint8ClampedArray): number => {
  let sum = 0;
  for (let i = 0; i < pixels.length; i += 4) sum += pixels[i]!;
  return sum / (pixels.length / 4);
};

// Engine R54 / mode R36: one layer's share of the live blend as a square greyscale picture in that layer's image space.
export async function layerWeightPreviewFixture(): Promise<LayerWeightPreviewSummary> {
  const inputs = await prepareInputs();
  if ('errorCode' in inputs) return { errorCode: inputs.errorCode } as LayerWeightPreviewSummary;
  const opened = await inputs.open();
  if (!opened.ok) return { errorCode: opened.error.code } as LayerWeightPreviewSummary;
  const session = opened.value;
  const fail = (code: string): LayerWeightPreviewSummary => ({ errorCode: code }) as LayerWeightPreviewSummary;

  const revisionStart = session.weightRevision;
  session.setLayerActive(0, true);
  const revisionAfterActive = session.weightRevision;
  session.applyLayerDrag({ op: 'add-remove', amount: -0.8 });
  const revisionAfterDrag = session.weightRevision;
  const low = await session.layerWeightPreview(0, PREVIEW_PX);
  if (!low.ok) return fail(low.error.code);
  const lowImage = await readGrey(low.value);
  session.applyLayerDrag({ op: 'add-remove', amount: 1 });
  const high = await session.layerWeightPreview(0, PREVIEW_PX);
  if (!high.ok) return fail(high.error.code);
  const highImage = await readGrey(high.value);
  const other = await session.layerWeightPreview(1, PREVIEW_PX);
  if (!other.ok) return fail(other.error.code);
  const otherImage = await readGrey(other.value);

  const valuesBefore = [...(session.liveBlendMaterial.uniforms.uLayerValue!.value as number[])];
  const snapshotBefore = session.getSnapshot();
  const memoryBefore = session.getSnapshot().memoryMiB;
  const again = await session.layerWeightPreview(0, PREVIEW_PX);
  if (!again.ok) return fail(again.error.code);
  const revisionAfterPreview = session.weightRevision;
  const valuesAfter = [...(session.liveBlendMaterial.uniforms.uLayerValue!.value as number[])]; // a copy: the array changes with the later edits
  const snapshotUnchanged = session.getSnapshot() === snapshotBefore;
  const memoryUnchangedMiB = session.getSnapshot().memoryMiB === memoryBefore;

  let greyOnly = true;
  let maxGrey = 0;
  for (let i = 0; i < highImage.pixels.length; i += 4) {
    const r = highImage.pixels[i]!;
    if (r !== highImage.pixels[i + 1] || r !== highImage.pixels[i + 2]) greyOnly = false;
    maxGrey = Math.max(maxGrey, r);
  }

  session.undo();
  const revisionAfterUndo = session.weightRevision;
  session.redo();
  const revisionAfterRedo = session.weightRevision;
  session.resetAll();
  const revisionAfterReset = session.weightRevision;
  session.setDebugProjection(true);
  const revisionAfterDebug = session.weightRevision;
  session.setDebugProjection(false);

  const bad = await session.layerWeightPreview(6, PREVIEW_PX);
  const badSize = await session.layerWeightPreview(0, 8);
  session.dispose();
  const afterDispose = await session.layerWeightPreview(0, PREVIEW_PX);
  inputs.close();
  return {
    width: highImage.width,
    height: highImage.height,
    greyOnly,
    cornerBlack: highImage.pixels[0] === 0,
    maxGrey,
    meanLow: meanRed(lowImage.pixels),
    meanHigh: meanRed(highImage.pixels),
    otherLayerDiffers: meanRed(otherImage.pixels) !== meanRed(highImage.pixels),
    materialValuesUnchanged: valuesBefore.length > 0 && valuesBefore.every((value, i) => value === valuesAfter[i]),
    snapshotUnchanged,
    memoryUnchangedMiB,
    revisionStart,
    revisionAfterActive,
    revisionAfterDrag,
    revisionAfterUndo,
    revisionAfterRedo,
    revisionAfterReset,
    revisionAfterDebug,
    revisionAfterPreview,
    ...(bad.ok ? {} : { badLayerCode: bad.error.code }),
    ...(badSize.ok ? {} : { badSizeCode: badSize.error.code }),
    ...(afterDispose.ok ? {} : { afterDisposeCode: afterDispose.error.code }),
  };
}
