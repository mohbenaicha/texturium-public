import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'vitest';
import { bakeCurrentRows, dilateGutter, rowsToBake, type BakedMaps, type BakeRow, type MasksRecord } from '../../src/materialMasks';
import { BakeSessionState } from '../../src/materialMasks/worker/bakeSessionState';
import { expandToRgba } from '../../src/app/masks/greyPng';
import { rasterizeIslandCoverage } from '../../src/uvCoverage/rasterizeIslandCoverage';
import { flatMaps, greyPlane, labelIslandGrid, makeIslandMesh, makeRecord, seededRandom } from '../support/maskBakeFixtures';

/**
 * mask-bake-session R2, task S1: the development-only harness. It times, in Node, the steps of one mask-popover release that are pure JavaScript (the same code the mask
 * worker runs) at S = 2048 and 4096, and the structured-clone cost that stands for the copies into and out of a worker. It is skipped unless MASK_PERF=1 and ships in no build.
 * Not measurable here (they need a browser): worker start, ImageBitmap creation, the texture upload and the PNG encode; the infrastructure.md budgets mark them as such.
 * Run: MASK_PERF=1 npx vitest run tests/perf/maskReleaseTiming.test.ts
 */
const ENABLED = process.env['MASK_PERF'] === '1';
const SIZES = [2048, 4096];
const RUNS = 3;

function median(run: () => unknown): number {
  const times: number[] = [];
  for (let index = 0; index < RUNS; index += 1) {
    const start = performance.now();
    run();
    times.push(performance.now() - start);
  }
  return times.sort((a, b) => a - b)[Math.floor(RUNS / 2)]!;
}

interface Row { size: number; step: string; ms: number }

describe.skipIf(!ENABLED)('mask-bake-session R2 timing harness', () => {
  it('mask-bake-session R2 reports the cost of each pure step of a release at both sizes', () => {
    const rows: Row[] = [];
    for (const size of SIZES) {
      const random = seededRandom(7);
      const mesh = makeIslandMesh(8);
      const labels = labelIslandGrid(size, 8, 0.1, (cell) => (cell % 9 === 8 ? 255 : cell % 6));
      const labelImage = { width: size, height: size, channels: 1 as const, data: labels };
      const base: BakedMaps = flatMaps(size, 128, 0);
      const grey = greyPlane(size, (index) => (index * 31) % 256);
      const record = (feather: number, mixRows: readonly number[] = []): MasksRecord => makeRecord(6, random, feather, mixRows);
      const note = (step: string, ms: number): void => void rows.push({ size, step, ms: Math.round(ms * 10) / 10 });

      let coverage: Uint8Array = new Uint8Array(0);
      note('O1 island coverage raster (8 x 8 islands)', median(() => (coverage = rasterizeIslandCoverage(mesh, size))));
      note('O2 structuredClone to the worker: labels + 2 base maps + coverage (4n)', median(() => structuredClone({ labels, rough: base.rough.data, metal: base.metal.data, coverage })));
      note('O7 structuredClone back: 2 maps (2n)', median(() => structuredClone({ rough: base.rough.data, metal: base.metal.data })));
      for (const feather of [0, 1, 4]) {
        const plain = record(feather);
        note(`O3+O4 lookup + feather ${feather} over masked texels, 2 maps, no gutter`, median(() => bakeCurrentRows(labelImage, plain, undefined, 'clamp', base)));
      }
      const mixed = record(1, [2]);
      note('O5 lookup + feather 1 + grain on one row (grey), 2 maps, no gutter', median(() => bakeCurrentRows(labelImage, mixed, grey, 'clamp', base)));
      const plain1 = record(1);
      const baked = bakeCurrentRows(labelImage, plain1, undefined, 'clamp', base);
      note('O6 gutter fill alone (dilateGutter, 2 maps)', median(() => dilateGutter(baked, coverage)));
      note('whole worker bake: feather 1 + gutter (what a release runs today)', median(() => bakeCurrentRows(labelImage, plain1, undefined, 'clamp', base, undefined, coverage)));
      // The session path (S8, S9): the same release on a session that already holds consistent maps, so it recomputes the dirty region only.
      const sessionStart = (): BakeSessionState => new BakeSessionState({ size, labels, maps: { rough: base.rough.data.slice(), metal: base.metal.data.slice() }, coverage });
      const withRough = (value: number): BakeRow[] => rowsToBake(plain1.rows).map((row, label) => (label === 2 ? { ...row, rough: value } : row));
      const session = sessionStart();
      note('S first edit in a session (every texel: the map is not yet consistent), rough only', median(() => session.edit({ rows: withRough(0.2), feather: 1, maps: ['rough'], changedLabels: 'all' })));
      let flip = 0.3;
      note('S later release of one label in the session (dirty region), rough only', median(() => session.edit({ rows: withRough((flip += 0.1)), feather: 1, maps: ['rough'], changedLabels: [2] })));
      note(`S region share of that release (tiles recomputed / all, no unit: ${session.lastEdit().path})`, Math.round(session.lastEdit().share * 1000) / 1000);
      note('O8a RGBA expansion of 2 maps for the bitmaps (page thread)', median(() => [expandToRgba(baked.rough), expandToRgba(baked.metal)]));
    }
    const table = rows.map((row) => `| ${row.size} | ${row.step} | ${row.ms} |`).join('\n');
    const text = `# Mask release timing (Node, ${new Date().toISOString().slice(0, 10)})\n\nProduced by \`MASK_PERF=1 npx vitest run tests/perf/maskReleaseTiming.test.ts\`; median of ${RUNS} runs; synthetic 8 x 8 island atlas, 6 labels, flat base maps. Browser-only steps (worker start, bitmap, upload, PNG encode) are not measured here.\n\n| S | Step | ms |\n|---|---|---|\n${table}\n`;
    writeFileSync(path.resolve(__dirname, '../../docs/masks-release-timing.md'), text);
    console.log(text);
  }, 600000);
});
