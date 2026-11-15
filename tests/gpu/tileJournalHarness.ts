import { WebGLRenderer, WebGLRenderTarget } from 'three';
import type { PaintSettings, StampPainter } from '../../src/materialgen/compositing/gpu/createStampPainter';
import { buildAtlas, COLOUR_ONLY, differences, GRID, MATERIAL, noise, SIDE, stamp, type Bytes } from './paintStampsHarness';

// Compositing T4 (architecture A6): the tile journal on real WebGL2, with all four maps painted so the sRGB, RGBA8, R8 and RG16F copies are all exercised.

const ALL: PaintSettings = { material: MATERIAL, height: { mode: 'replace', value: 0.9 }, edgeBurn: { direction: 'raise', width: 2 } };
type Maps = Record<'albedo' | 'orm' | 'height' | 'normal', Uint8Array>;
const opaque = (seed: number): Bytes => { const out = noise(SIDE * SIDE * 4, seed); for (let index = 3; index < out.length; index += 4) out[index] = 255; return out; };

export async function tileJournalFixture() {
  const { createStampPainter } = await import('../../src/materialgen/compositing/gpu/createStampPainter');
  const { createTileJournal } = await import('../../src/materialgen/compositing/gpu/createTileJournal');
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas'), antialias: false, alpha: false });
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const atlas = buildAtlas();
  const makePainter = (): StampPainter => createStampPainter(renderer, {
    side: SIDE, atlas, grid: GRID, normalDirection: 'opengl',
    maps: { albedo: opaque(1), orm: opaque(2), height: noise(SIDE * SIDE, 3), normal: opaque(4) },
  });
  const snap = (painter: StampPainter): Maps => ({ albedo: painter.readBytes('albedo'), orm: painter.readBytes('orm'), height: painter.readBytes('height'), normal: painter.readBytes('normal') });
  const diff = (a: Maps, b: Maps): number[] => [differences(a.albedo, b.albedo, 4).count, differences(a.orm, b.orm, 4).count, differences(a.height, b.height, 1).count, differences(a.normal, b.normal, 4).count];
  const result: Record<string, unknown> = {};

  // byte exact undo and redo of every map, over two overlapping strokes
  {
    const painter = makePainter();
    const journal = createTileJournal(renderer, painter, {});
    const stroke = (x: number, y: number, settings = ALL): void => {
      journal.beginStroke();
      painter.paint([stamp({ x, y, size: 0.3, hardness: 0.6, shape: 2 }), stamp({ x: x + 0.1, y, size: 0.2, shape: 0, angle: 0.4, hardness: 0.5 })], settings);
      painter.paint([stamp({ x, y: y + 0.1, size: 0.25, shape: 1, hardness: 0.7 })], settings);
      journal.endStroke();
    };
    const s0 = snap(painter);
    stroke(0.4, 0.4);
    const s1 = snap(painter);
    stroke(0.5, 0.45);
    const s2 = snap(painter);
    result['strokesChanged'] = [diff(s0, s1), diff(s1, s2)];
    result['flagsAfterStrokes'] = [journal.canUndo(), journal.canRedo()];
    result['undo2'] = [journal.undo(), ...diff(snap(painter), s1)];
    result['flagsMid'] = [journal.canUndo(), journal.canRedo()];
    result['undo1'] = [journal.undo(), ...diff(snap(painter), s0)];
    result['undoEmpty'] = journal.undo();
    result['redo1'] = [journal.redo(), ...diff(snap(painter), s1)];
    result['redo2'] = [journal.redo(), ...diff(snap(painter), s2)];
    result['redoEmpty'] = journal.redo();
    journal.undo();
    stroke(0.7, 0.7);
    result['redoClearedByStroke'] = [journal.canRedo(), journal.canUndo(), journal.stats().redoEntries];
    painter.dispose();
    journal.dispose();
  }

  // a tile is saved once per stroke however often it is painted, and only the maps painted are saved
  {
    const painter = makePainter();
    const journal = createTileJournal(renderer, painter, {});
    journal.beginStroke();
    for (let index = 0; index < 5; index += 1) painter.paint([stamp({ size: 0.1, x: 0.5, y: 0.5 })], COLOUR_ONLY);
    journal.endStroke();
    result['slotsOneStroke'] = journal.stats().slotsInUse;
    painter.dispose();
    journal.dispose();
  }

  // the budget is bytes: the oldest strokes drop out silently and the rest still undo exactly
  {
    const painter = makePainter();
    const journal = createTileJournal(renderer, painter, { tile: 64, pageSlots: { columns: 4, rows: 2 }, budgetBytes: 4 * 8 * 16384 });
    const states: Maps[] = [snap(painter)];
    for (let index = 0; index < 10; index += 1) {
      journal.beginStroke();
      painter.paint([stamp({ x: 0.25, y: 0.25, size: 0.1, angle: index * 0.3, shape: index % 3 })], COLOUR_ONLY); // crosses a tile corner: 4 tiles
      journal.endStroke();
      states.push(snap(painter));
    }
    let undone = 0;
    while (journal.undo()) undone += 1;
    result['budgetUndone'] = undone;
    const reached = states[10 - undone]!;
    result['budgetLandedOnState'] = [differences(painter.readBytes('albedo'), reached.albedo, 4).count, differences(painter.readBytes('orm'), reached.orm, 4).count];
    result['budgetNotInitial'] = differences(painter.readBytes('albedo'), states[0]!.albedo, 4).count > 0;
    painter.dispose();
    journal.dispose();
  }

  // one stroke larger than the whole budget is applied but not kept, and the strokes before it can no longer be undone
  {
    const painter = makePainter();
    const journal = createTileJournal(renderer, painter, { tile: 64, pageSlots: { columns: 4, rows: 2 }, budgetBytes: 2 * 8 * 16384 });
    journal.beginStroke();
    painter.paint([stamp({ x: 0.25, y: 0.25, size: 0.1 })], COLOUR_ONLY);
    result['smallKept'] = journal.endStroke();
    const before = snap(painter);
    journal.beginStroke();
    painter.paint([0.25, 0.75].flatMap((x) => [0.25, 0.75].map((y) => stamp({ x, y, size: 0.5 }))), COLOUR_ONLY);
    result['bigKept'] = journal.endStroke();
    result['bigApplied'] = differences(painter.readBytes('albedo'), before.albedo, 4).count > 0;
    result['afterBig'] = [journal.canUndo(), journal.undo()];
    painter.dispose();
    journal.dispose();
  }

  // the renderer is left as found by undo and redo
  {
    const painter = makePainter();
    const journal = createTileJournal(renderer, painter, {});
    journal.beginStroke();
    painter.paint([stamp()], ALL);
    journal.endStroke();
    const probe = new WebGLRenderTarget(8, 8);
    renderer.setRenderTarget(probe);
    journal.undo();
    journal.redo();
    result['stateTarget'] = renderer.getRenderTarget() === probe;
    result['stateColourMask'] = Array.from(gl.getParameter(gl.COLOR_WRITEMASK) as boolean[]);
    renderer.setRenderTarget(null);
    probe.dispose();
    painter.dispose();
    journal.dispose();
  }

  result['glError'] = gl.getError();
  renderer.dispose();
  return result;
}
