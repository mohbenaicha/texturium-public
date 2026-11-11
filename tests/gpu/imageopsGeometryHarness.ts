import { WebGLRenderer } from 'three';
import { bakeTiling, mirrorMap, scaleRectToSquare, swapDiagonals, ImageTooLargeError } from '../../src/materialgen/imageops/geometry/geometryOps';
import { planMirror, type Quadrant } from '../../src/materialgen/imageops/geometry/mirrorPlan';
import { createGpuContext } from '../../src/materialgen/imageops/gpu/gpuContext';
import { toRgba, type PixelImage } from '../../src/materialgen/imageops/gpu/pixelFormats';
import { makeChecker, makeConstant, makeGradient, makePattern, maxDifference, referenceSwap, referenceTwoByTwoBake, texel, type RgbaImage } from '../support/imageopsReference';

const asPixels = (image: RgbaImage): PixelImage => ({ width: image.size, height: image.size, channels: 4, data: image.data });
const asRgba = (image: PixelImage): RgbaImage => ({ size: image.width, data: toRgba(image) });

function withContext<T>(run: (ctx: ReturnType<typeof createGpuContext>) => Promise<T>): Promise<T> {
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  const ctx = createGpuContext(renderer);
  return run(ctx).finally(() => {
    ctx.dispose();
    renderer.dispose();
  });
}

export interface GeometryChecks {
  mirrorLeftHalfMaxDiff: number; // R33: out(S-1-x, y) = in(x, y) for the selected left half
  mirrorSelectedUnchangedMaxDiff: number;
  mirrorAroundCornerMaxDiff: number; // R32 around: the far corner is the point reflection of the selected one
  mirrorNormalRedSum: number; // R34: red of a mirrored texel + red of its source = 255
  mirrorNormalGreenUnchanged: boolean;
  swapMaxDiff: number; // R36
  swapTwiceMaxDiff: number;
  bakeQuadrantsMaxDiff: number; // R40
  bakeAlbedoCheckerValue: number; // R4: a one-texel checker averages to linear 0.5, which is sRGB 188
  bakeGreyCheckerValue: number;
  scaleConstantMaxDiff: number; // R26
  cropCornerDiff: number; // R30
  scaleNormalLengthError: number; // R27
  tooLargeRefused: boolean; // R24
  poolLiveAfter: number; // R7
}

export function geometryFixture(): Promise<GeometryChecks> {
  return withContext(async (ctx) => {
    const size = 64;
    const pattern = makePattern(size);
    const select = (...quadrants: Quadrant[]) => new Set(quadrants);

    const left = await mirrorMap(ctx, { image: asPixels(pattern), kind: 'height' }, planMirror('pair', select('TL', 'BL'))!);
    const leftRgba = asRgba(left);
    let mirrorLeftHalfMaxDiff = 0;
    let mirrorSelectedUnchangedMaxDiff = 0;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size / 2; x += 1) {
        const source = texel(pattern, x, y);
        mirrorLeftHalfMaxDiff = Math.max(mirrorLeftHalfMaxDiff, ...texel(leftRgba, size - 1 - x, y).map((value, c) => Math.abs(value - source[c]!)));
        mirrorSelectedUnchangedMaxDiff = Math.max(mirrorSelectedUnchangedMaxDiff, ...texel(leftRgba, x, y).map((value, c) => Math.abs(value - source[c]!)));
      }
    }

    const around = asRgba(await mirrorMap(ctx, { image: asPixels(pattern), kind: 'height' }, planMirror('around', select('TL'))!));
    let mirrorAroundCornerMaxDiff = 0;
    for (let y = 0; y < size / 2; y += 1) {
      for (let x = 0; x < size / 2; x += 1) {
        const source = texel(pattern, x, y);
        mirrorAroundCornerMaxDiff = Math.max(mirrorAroundCornerMaxDiff, ...texel(around, size - 1 - x, size - 1 - y).map((value, c) => Math.abs(value - source[c]!)));
      }
    }

    const normal = asRgba(await mirrorMap(ctx, { image: asPixels(pattern), kind: 'normal' }, planMirror('pair', select('TL', 'BL'))!));
    const sourceTexel = texel(pattern, 5, 9);
    const mirroredTexel = texel(normal, size - 1 - 5, 9);

    const swapped = await swapDiagonals(ctx, { image: asPixels(pattern), kind: 'albedo' });
    const swapMaxDiff = maxDifference(asRgba(swapped).data, referenceSwap(pattern).data);
    const twice = await swapDiagonals(ctx, { image: swapped, kind: 'albedo' });
    const swapTwiceMaxDiff = maxDifference(asRgba(twice).data, pattern.data);

    const baked = await bakeTiling(ctx, { image: asPixels(pattern), kind: 'height' }, { tx: 2, ty: 2, ox: 0, oy: 0 });
    const bakeQuadrantsMaxDiff = maxDifference(asRgba(baked).data, referenceTwoByTwoBake(pattern).data);
    const checker = makeChecker(size);
    const albedoChecker = asRgba(await bakeTiling(ctx, { image: asPixels(checker), kind: 'albedo' }, { tx: 2, ty: 2, ox: 0, oy: 0 }));
    const greyChecker = asRgba(await bakeTiling(ctx, { image: asPixels(checker), kind: 'rough' }, { tx: 2, ty: 2, ox: 0, oy: 0 }));

    const constant = makeConstant(size, [90, 140, 200]);
    const scaled = asRgba(await scaleRectToSquare(ctx, { image: asPixels(constant), kind: 'height' }, { x: 8, y: 4, width: 48, height: 52 }, size));
    const gradient = makeGradient(size);
    const cropped = asRgba(await scaleRectToSquare(ctx, { image: asPixels(gradient), kind: 'height' }, { x: 4, y: 6, width: 56, height: 58 }, size));
    const cornerSource = texel(gradient, 4, 6);
    const cornerResult = texel(cropped, 0, 0);

    const flatNormal = makeConstant(size, [140, 120, 200]);
    const normalScaled = asRgba(await scaleRectToSquare(ctx, { image: asPixels(flatNormal), kind: 'normal' }, { x: 0, y: 0, width: 64, height: 64 }, 32));
    const [r, g, b] = texel(normalScaled, 3, 3).map((value) => (value / 255) * 2 - 1) as [number, number, number];

    let tooLargeRefused = false;
    try {
      await scaleRectToSquare(ctx, { image: { width: ctx.maxTextureSize() + 1, height: 1, channels: 4, data: new Uint8Array(4) }, kind: 'height' }, { x: 0, y: 0, width: 1, height: 1 }, 8);
    } catch (error) {
      tooLargeRefused = error instanceof ImageTooLargeError;
    }

    return {
      mirrorLeftHalfMaxDiff,
      mirrorSelectedUnchangedMaxDiff,
      mirrorAroundCornerMaxDiff,
      mirrorNormalRedSum: sourceTexel[0]! + mirroredTexel[0]!,
      mirrorNormalGreenUnchanged: sourceTexel[1] === mirroredTexel[1],
      swapMaxDiff,
      swapTwiceMaxDiff,
      bakeQuadrantsMaxDiff,
      bakeAlbedoCheckerValue: texel(albedoChecker, 10, 10)[0]!,
      bakeGreyCheckerValue: texel(greyChecker, 10, 10)[0]!,
      scaleConstantMaxDiff: Math.max(...[0, 1, 2].map((c) => Math.abs(texel(scaled, 20, 20)[c]! - [90, 140, 200][c]!))),
      cropCornerDiff: Math.max(...[0, 1, 2].map((c) => Math.abs(cornerResult[c]! - cornerSource[c]!))),
      scaleNormalLengthError: Math.abs(Math.hypot(r, g, b) - 1),
      tooLargeRefused,
      poolLiveAfter: ctx.pool.liveCount(),
    };
  });
}
