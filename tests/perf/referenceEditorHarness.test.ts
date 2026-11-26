import { describe, it } from 'vitest';
import { EditDocument } from '../../src/referenceEditor/document/EditDocument';
import { createRaster } from '../../src/referenceEditor/model/raster';
import { paintStroke } from '../../src/referenceEditor/ops/paintStroke';
import { selectRect } from '../../src/referenceEditor/ops/selectRect';
import { DirtyTiles } from '../../src/referenceEditor/render/dirtyTiles';

/**
 * reference-editor R19, task E1: the development-only harness. Times, in Node, the pure-JavaScript operations of infrastructure.md (P1, P2, P4-P9, P10) at 2048 and
 * 4096 px. Not measurable here (they need a browser): overlay putImageData, decode, PNG encode. Skipped unless REFEDIT_PERF=1; ships in no build.
 * Run: $env:REFEDIT_PERF=1; npx vitest run tests/perf/referenceEditorHarness.test.ts
 */
const ENABLED = process.env['REFEDIT_PERF'] === '1';
const RUNS = 5;
const RED = 0xff0000ff;

function median(run: () => unknown): number {
  const times: number[] = [];
  for (let i = 0; i < RUNS; i += 1) {
    const start = performance.now();
    run();
    times.push(performance.now() - start);
  }
  return times.sort((a, b) => a - b)[Math.floor(RUNS / 2)]!;
}

describe.skipIf(!ENABLED)('referenceEditor timing harness (R19, E1)', () => {
  it('prints the operation timings', () => {
    const rows: Array<{ size: number; op: string; ms: string }> = [];
    for (const size of [2048, 4096]) {
      const add = (op: string, ms: number): void => { rows.push({ size, op, ms: ms.toFixed(2) }); };
      const doc = EditDocument.create(createRaster(size, size));
      const stroke = (width: number, length: number, first: boolean) => (): void => {
        const journal = doc.beginJournal();
        paintStroke(doc.raster, null, { from: { x: 100, y: 100 }, to: { x: 100 + length, y: 100 }, first }, width, RED, journal);
      };
      add('P1 stroke seg size 48, 100 px', median(stroke(48, 100, false)));
      add('P2 stroke first seg size 512, 500 px', median(stroke(512, 500, true)));
      add('P4 select full rect', median(() => { const journal = doc.beginJournal(); selectRect(doc.mask, { x: 0, y: 0, w: size, h: size }, journal); }));
      add('P5 invert', median(() => doc.invert()));
      add('P6 fill full selection', median(() => { doc.invert(); doc.fill(RED); }));
      add('P8 undo+redo (history)', median(() => { doc.undo(); doc.redo(); }));
      add('P10 dirty drain 256x256', median(() => { const d = new DirtyTiles(size, size); d.mark({ x: 0, y: 0, w: 256, h: 256 }); d.drain(); }));
      add('P7 crop full box', median(() => { const copy = EditDocument.create(createRaster(size, size)); const j = copy.beginJournal(); selectRect(copy.mask, { x: 0, y: 0, w: size, h: size }, j); copy.push({ kind: 'tiles', journal: j, changesPixels: false }); copy.crop(RED); }));
    }
    console.table(rows);
  });
});
