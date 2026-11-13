import { WebGLRenderer } from 'three';
import { createDefaultEditValues, type EditMapKind, type EditValues } from '../../src/materialgen/imageops/filters/editControls';
import { createFilterSession } from '../../src/materialgen/imageops/filters/filterSession';
import { createGpuContext } from '../../src/materialgen/imageops/gpu/gpuContext';
import type { PixelImage } from '../../src/materialgen/imageops/gpu/pixelFormats';

function withContext<T>(run: (ctx: ReturnType<typeof createGpuContext>) => Promise<T>): Promise<T> {
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  const ctx = createGpuContext(renderer);
  return run(ctx).finally(() => {
    ctx.dispose();
    renderer.dispose();
  });
}

const grey = (size: number, value: (x: number, y: number) => number): PixelImage => {
  const data = new Uint8Array(size * size);
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) data[y * size + x] = Math.max(0, Math.min(255, Math.round(value(x, y))));
  return { width: size, height: size, channels: 1, data };
};

const rgb = (size: number, texel: (x: number, y: number) => [number, number, number]): PixelImage => {
  const data = new Uint8Array(size * size * 3);
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) data.set(texel(x, y), (y * size + x) * 3);
  return { width: size, height: size, channels: 3, data };
};

const soft = (x: number, y: number, size: number): number => 128 + 70 * Math.sin((x / size) * Math.PI * 4) * Math.cos((y / size) * Math.PI * 2) + 30 * Math.sin(((x + y) / size) * Math.PI * 6);

async function applyOnce(ctx: ReturnType<typeof createGpuContext>, image: PixelImage, kind: EditMapKind, values: EditValues): Promise<PixelImage> {
  const session = createFilterSession(ctx, { image, kind });
  try {
    return await session.renderFinal({ ...createDefaultEditValues(kind), ...values });
  } finally {
    session.close();
  }
}

const maxDiff = (a: Uint8Array, b: Uint8Array): number => a.reduce((worst, value, i) => Math.max(worst, Math.abs(value - b[i]!)), 0);
const meanDiff = (a: Uint8Array, b: Uint8Array): number => a.reduce((sum, value, i) => sum + Math.abs(value - b[i]!), 0) / a.length;

export interface FilterChecks {
  identityMaxDiff: Record<string, number>; // R15
  toneMaxDiff: Record<string, number>; // R14/R20 closed-form single controls on a grey ramp
  normalizeSpan: [number, number]; // R20
  normalizeFlatChanged: boolean;
  albedoExposure: number; // R4: linear-light exposure of an sRGB 128 grey
  albedoSaturationSpread: number; // saturation 0 makes r = g = b
  albedoHueMoved: boolean;
  albedoTemperatureWarm: boolean;
  chainedMaxDiff: number; // R20 blur 3 + sharpness 1 vs sharpness 1 on the blurred image
  tileSafeMaxDiff: number; // R6
  previewScaleMeanDiff: number; // R21
  poolGrowth: number; // R7
  poolLiveAfterClose: number;
  normalLengthError: number; // R22
  normalMinZ: number;
  mixin: MixinChecks; // R82-R85
}

export interface MixinChecks {
  rightBrighterRed: number; // red of the middle texel of a flat normal mixed with an albedo that brightens left to right: below 128
  downBrighterGreen: number; // green of the middle texel with an albedo that brightens top to bottom: above 128
  uniformMaxDiff: number; // a uniform albedo changes nothing
  zeroMaxDiff: number; // amount 0 changes nothing
  lengthError: number; // the result is normalised
  poolLiveAfterClose: number;
}

async function mixinChecks(ctx: ReturnType<typeof createGpuContext>): Promise<MixinChecks> {
  const size = 64;
  const flat = rgb(size, () => [128, 128, 255]);
  const alongX = rgb(size, (x) => [x * 4, x * 4, x * 4]);
  const alongY = rgb(size, (_x, y) => [y * 4, y * 4, y * 4]);
  const uniform = rgb(size, () => [120, 120, 120]);
  const mixOnce = async (albedo: PixelImage, amount: number): Promise<PixelImage> => {
    const session = createFilterSession(ctx, { image: flat, kind: 'normal', albedo });
    try {
      return await session.renderFinal({ ...createDefaultEditValues('normal'), albedoMix: amount });
    } finally {
      session.close();
    }
  };
  const live = ctx.pool.liveCount();
  const middle = (size / 2) * size + size / 2;
  const sideways = await mixOnce(alongX, 2);
  const downwards = await mixOnce(alongY, 2);
  const unchanged = await mixOnce(uniform, 2);
  const zero = await mixOnce(alongX, 0);
  let lengthError = 0;
  for (let i = 0; i < size * size; i += 1) {
    const n = [0, 1, 2].map((c) => (sideways.data[i * 3 + c]! / 255) * 2 - 1) as [number, number, number];
    lengthError = Math.max(lengthError, Math.abs(Math.hypot(...n) - 1));
  }
  return {
    rightBrighterRed: sideways.data[middle * 3]!,
    downBrighterGreen: downwards.data[middle * 3 + 1]!,
    uniformMaxDiff: maxDiff(unchanged.data, flat.data),
    zeroMaxDiff: maxDiff(zero.data, flat.data),
    lengthError,
    poolLiveAfterClose: ctx.pool.liveCount() - live,
  };
}

export function filterFixture(): Promise<FilterChecks> {
  return withContext(async (ctx) => {
    const size = 64;

    const identityMaxDiff: Record<string, number> = {};
    const ramp = grey(size, (x, y) => ((y * size + x) * 255) / (size * size - 1));
    const colours = rgb(size, (x, y) => [(x * 4 + y) % 256, (y * 4 + x * 3) % 256, (x * y) % 256]);
    const fullRange = rgb(size, (x, y) => { const v = (y * size + x) % 256; return [v, 255 - v, (v * 7) % 256]; });
    for (const kind of ['rough', 'metal', 'ao', 'height'] as const) identityMaxDiff[kind] = maxDiff((await applyOnce(ctx, ramp, kind, {})).data, ramp.data);
    identityMaxDiff['albedo'] = maxDiff((await applyOnce(ctx, fullRange, 'albedo', {})).data, fullRange.data);
    identityMaxDiff['albedoColours'] = maxDiff((await applyOnce(ctx, colours, 'albedo', {})).data, colours.data);
    identityMaxDiff['normal'] = maxDiff((await applyOnce(ctx, colours, 'normal', {})).data, colours.data);

    const toneCases: Record<string, { values: EditValues; expect: (v: number) => number }> = {
      brightness: { values: { brightness: 0.1 }, expect: (v) => v + 0.1 },
      exposure: { values: { exposure: 1 }, expect: (v) => v * 2 },
      contrast: { values: { contrast: 2 }, expect: (v) => (v - 0.5) * 2 + 0.5 },
      gamma: { values: { gamma: 2 }, expect: (v) => v ** 2 },
      invert: { values: { invert: 1 }, expect: (v) => 1 - v },
      levels: { values: { levelsMin: 0.2, levelsMax: 0.8 }, expect: (v) => Math.min(1, Math.max(0, (v - 0.2) / 0.6)) },
      levelsMid: { values: { levelsMid: 2 }, expect: (v) => v ** 0.5 },
      histogram: { values: { histogramRemap: 2 }, expect: (v) => v ** 2 },
      heightIntensity: { values: { heightIntensity: 2 }, expect: (v) => (v - 0.5) * 2 + 0.5 },
    };
    const toneMaxDiff: Record<string, number> = {};
    for (const [name, { values, expect }] of Object.entries(toneCases)) {
      const out = await applyOnce(ctx, ramp, 'height', values);
      const reference = ramp.data.map((value) => Math.round(Math.min(1, Math.max(0, expect(value / 255))) * 255));
      toneMaxDiff[name] = maxDiff(out.data, reference);
    }
    const bias = await applyOnce(ctx, ramp, 'rough', { roughnessBias: 0.2 });
    toneMaxDiff['roughnessBias'] = maxDiff(bias.data, ramp.data.map((value) => Math.round(Math.min(1, value / 255 + 0.2) * 255)));

    const ranged = grey(size, (x) => 51 + (x / (size - 1)) * 128); // luma 0.2..0.7
    const normalised = await applyOnce(ctx, ranged, 'rough', { normalize: 1 });
    const flat = grey(size, () => 90);
    const flatOut = await applyOnce(ctx, flat, 'rough', { normalize: 1 });

    const midGrey = rgb(size, () => [128, 128, 128]);
    const exposed = await applyOnce(ctx, midGrey, 'albedo', { exposure: 1 });
    const saturated = await applyOnce(ctx, rgb(size, () => [200, 80, 40]), 'albedo', { saturation: 0 });
    const hued = await applyOnce(ctx, rgb(size, () => [200, 60, 40]), 'albedo', { hue: 180 });
    const warm = await applyOnce(ctx, midGrey, 'albedo', { temperature: 0.5 });

    const base = grey(size, (x, y) => soft(x, y, size));
    const blurred = await applyOnce(ctx, base, 'height', { blur: 3 });
    const both = await applyOnce(ctx, base, 'height', { blur: 3, sharpness: 1 });
    const sharpAfter = await applyOnce(ctx, blurred, 'height', { sharpness: 1 });

    const bar = grey(size, (x, y) => (x <= 1 || x >= size - 2 ? 230 : 40 + (y % 7)));
    const rolled = (image: PixelImage, by: number): PixelImage => grey(size, (x, y) => image.data[y * size + ((x + by) % size)]!);
    const direct = await applyOnce(ctx, bar, 'height', { blur: 2 });
    const viaRoll = rolled(await applyOnce(ctx, rolled(bar, size / 2), 'height', { blur: 2 }), size / 2);

    const big = 256;
    const bigBase = grey(big, (x, y) => soft(x, y, big));
    const bigSession = createFilterSession(ctx, { image: bigBase, kind: 'height', previewSize: 128 });
    const values = { ...createDefaultEditValues('height'), blur: 6, sharpness: 0.5, highpass: 0.5 };
    const full = await bigSession.renderFinal(values);
    const previewImage = await bigSession.renderPreview(values);
    bigSession.close();
    const down = new Uint8Array(128 * 128);
    for (let y = 0; y < 128; y += 1) for (let x = 0; x < 128; x += 1) down[y * 128 + x] = Math.round((full.data[2 * y * big + 2 * x]! + full.data[2 * y * big + 2 * x + 1]! + full.data[(2 * y + 1) * big + 2 * x]! + full.data[(2 * y + 1) * big + 2 * x + 1]!) / 4);

    const liveBefore = ctx.pool.liveCount();
    const session = createFilterSession(ctx, { image: base, kind: 'height' });
    await session.renderPreview({ ...createDefaultEditValues('height'), blur: 1 });
    const afterFirst = ctx.pool.liveCount();
    for (let i = 0; i < 50; i += 1) await session.renderPreview({ ...createDefaultEditValues('height'), blur: 1 + (i % 7) * 0.5, sharpness: (i % 3) * 0.1 });
    const afterMany = ctx.pool.liveCount();
    session.close();

    const noisy = rgb(size, (x, y) => {
      const a = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const b = Math.sin(x * 39.346 + y * 11.135) * 24634.6345;
      const nx = (a - Math.floor(a) - 0.5) * 0.8;
      const ny = (b - Math.floor(b) - 0.5) * 0.8;
      const length = Math.hypot(nx, ny, 1);
      return [Math.round(((nx / length) * 0.5 + 0.5) * 255), Math.round(((ny / length) * 0.5 + 0.5) * 255), Math.round(((1 / length) * 0.5 + 0.5) * 255)];
    });
    const denoised = await applyOnce(ctx, noisy, 'normal', { denoise: 2 });
    let lengthError = 0;
    let minZ = 1;
    for (let i = 0; i < size * size; i += 1) {
      const n = [0, 1, 2].map((c) => (denoised.data[i * 3 + c]! / 255) * 2 - 1) as [number, number, number];
      lengthError = Math.max(lengthError, Math.abs(Math.hypot(...n) - 1));
      minZ = Math.min(minZ, n[2]);
    }

    const pixel = (image: PixelImage): number[] => Array.from(image.data.subarray(0, 3));
    const sat = pixel(saturated);
    const hue = pixel(hued);
    const warmPixel = pixel(warm);
    return {
      identityMaxDiff,
      toneMaxDiff,
      normalizeSpan: [Math.min(...normalised.data), Math.max(...normalised.data)],
      normalizeFlatChanged: flatOut.data.some((value) => value !== 90),
      albedoExposure: pixel(exposed)[0]!,
      albedoSaturationSpread: Math.max(...sat) - Math.min(...sat),
      albedoHueMoved: hue[1]! > hue[0]! || hue[2]! > hue[0]!,
      albedoTemperatureWarm: warmPixel[0]! > warmPixel[2]!,
      chainedMaxDiff: maxDiff(both.data, sharpAfter.data),
      tileSafeMaxDiff: maxDiff(direct.data, viaRoll.data),
      previewScaleMeanDiff: meanDiff(previewImage.data, down),
      poolGrowth: afterMany - afterFirst,
      poolLiveAfterClose: ctx.pool.liveCount() - liveBefore,
      normalLengthError: lengthError,
      normalMinZ: minZ,
      mixin: await mixinChecks(ctx),
    };
  });
}
