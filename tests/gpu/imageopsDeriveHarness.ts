import { WebGLRenderer } from 'three';
import { createDefaultAoValues } from '../../src/materialgen/imageops/derive/aoParams';
import { createAoSession } from '../../src/materialgen/imageops/derive/aoSession';
import { createGpuContext } from '../../src/materialgen/imageops/gpu/gpuContext';
import type { PixelImage } from '../../src/materialgen/imageops/gpu/pixelFormats';
import { ORM_DEFAULTS, buildOrmPack } from '../../src/materialgen/imageops/pack/ormPack';

const SIZE = 64;
const grey = (value: (x: number, y: number) => number): PixelImage => {
  const data = new Uint8Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) data[y * SIZE + x] = Math.round(value(x, y));
  return { width: SIZE, height: SIZE, channels: 1, data };
};
const constantNormal = (rgb: [number, number, number]): PixelImage => {
  const data = new Uint8Array(SIZE * SIZE * 3);
  for (let i = 0; i < SIZE * SIZE; i += 1) data.set(rgb, i * 3);
  return { width: SIZE, height: SIZE, channels: 3, data };
};

// The spec's formula (R41) written out on the CPU with wrapped bilinear sampling.
function referenceAoFromHeight(height: PixelImage, depth: number, strength: number, spread: number): Uint8Array {
  const at = (x: number, y: number): number => height.data[(((y % SIZE) + SIZE) % SIZE) * SIZE + (((x % SIZE) + SIZE) % SIZE)]! / 255;
  const bilinear = (x: number, y: number): number => {
    const fx = x - 0.5;
    const fy = y - 0.5;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    return (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty;
  };
  const directions = [[1, 0], [Math.SQRT1_2, Math.SQRT1_2], [0, 1], [-Math.SQRT1_2, Math.SQRT1_2], [-1, 0], [-Math.SQRT1_2, -Math.SQRT1_2], [0, -1], [Math.SQRT1_2, -Math.SQRT1_2]] as const;
  const out = new Uint8Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const centre = at(x, y);
      let sum = 0;
      let weight = 0;
      for (const [dx, dy] of directions) {
        for (let k = 1; k <= 4; k += 1) {
          sum += Math.max(0, (bilinear(x + 0.5 + dx * spread * (k / 4), y + 0.5 + dy * spread * (k / 4)) - centre) * depth) / k;
          weight += 1 / k;
        }
      }
      out[y * SIZE + x] = Math.round((1 - Math.min(1, Math.max(0, (sum / weight) * strength))) * 255);
    }
  }
  return out;
}

export interface DeriveChecks {
  flatHeightMin: number; // R41
  squareMaxDiff: number; // R41 against the CPU formula
  squareTopValue: number;
  squareBesideBase: number;
  flatNormalMin: number; // R42
  curvedNormalDarker: boolean;
  ormMaxDiff: number; // R46/R47
  ormConstant: number[];
  ormDefaults: number[];
  ormNoneIsNull: boolean;
  poolLive: number;
}

export async function deriveFixture(): Promise<DeriveChecks> {
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  const ctx = createGpuContext(renderer);
  try {
    const run = async (image: PixelImage, source: 'height' | 'normal', values = {}): Promise<PixelImage> => {
      const session = createAoSession(ctx, { image, source });
      try {
        return await session.renderFinal({ ...createDefaultAoValues(source), ...values });
      } finally {
        session.close();
      }
    };

    const flat = await run(grey(() => 90), 'height');
    const square = grey((x, y) => (x >= 24 && x < 40 && y >= 24 && y < 40 ? 200 : 60));
    const aoSquare = await run(square, 'height', { spread: 8 });
    const reference = referenceAoFromHeight(square, 2.4, 0.96, 8);
    const flatNormal = await run(constantNormal([128, 128, 255]), 'normal');
    const bump = constantNormal([128, 128, 255]);
    for (let y = 28; y < 36; y += 1) for (let x = 28; x < 36; x += 1) bump.data.set([200, 128, 200], (y * SIZE + x) * 3);
    const aoBump = await run(bump, 'normal', { spread: 8 });

    const ao = grey(() => 10);
    const rough = grey((x) => x * 3);
    const metal = grey((_, y) => y * 2);
    const lease = buildOrmPack(ctx, { ao, rough, metal }, SIZE)!;
    const packed = await ctx.read(lease.target);
    let ormMaxDiff = 0;
    for (let i = 0; i < SIZE * SIZE; i += 1) {
      ormMaxDiff = Math.max(ormMaxDiff, Math.abs(packed[i * 4]! - ao.data[i]!), Math.abs(packed[i * 4 + 1]! - rough.data[i]!), Math.abs(packed[i * 4 + 2]! - metal.data[i]!), Math.abs(packed[i * 4 + 3]! - 255));
    }
    lease.release();
    const onlyRough = buildOrmPack(ctx, { rough: grey(() => 20) }, SIZE)!;
    const defaults = await ctx.read(onlyRough.target);
    onlyRough.release();
    const constant = buildOrmPack(ctx, { ao: grey(() => 10), rough: grey(() => 20), metal: grey(() => 30) }, SIZE)!;
    const constantPixels = Array.from((await ctx.read(constant.target)).subarray(0, 4));
    constant.release();

    return {
      flatHeightMin: Math.min(...flat.data),
      squareMaxDiff: aoSquare.data.reduce((worst, value, i) => Math.max(worst, Math.abs(value - reference[i]!)), 0),
      squareTopValue: aoSquare.data[32 * SIZE + 32]!,
      squareBesideBase: aoSquare.data[32 * SIZE + 22]!,
      flatNormalMin: Math.min(...flatNormal.data),
      curvedNormalDarker: aoBump.data[32 * SIZE + 27]! < 255,
      ormMaxDiff,
      ormConstant: constantPixels,
      ormDefaults: [ORM_DEFAULTS.ao, ORM_DEFAULTS.rough, ORM_DEFAULTS.metal, ...Array.from(defaults.subarray(0, 4))],
      ormNoneIsNull: buildOrmPack(ctx, {}, SIZE) === null,
      poolLive: ctx.pool.liveCount(),
    };
  } finally {
    ctx.dispose();
    renderer.dispose();
  }
}
