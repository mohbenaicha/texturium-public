import { WebGLRenderer } from 'three';
import { DEFAULT_BRUSH, updateBrushValue, type BrushParams } from '../../src/materialgen/compositing/plan/brushParams';
import type { PaintSession } from '../../src/materialgen/compositing/session/createPaintSession';
import { buildAtlas, differences, GRID, MATERIAL, noise, SIDE, type Bytes } from './paintStampsHarness';

// Compositing T5: the paint session (pointer strokes, lines, queue, undo, readback) on real WebGL2.

const opaque = (seed: number): Bytes => { const out = noise(SIDE * SIDE * 4, seed); for (let index = 3; index < out.length; index += 4) out[index] = 255; return out; };

export async function paintSessionFixture() {
  const { createPaintSession } = await import('../../src/materialgen/compositing/session/createPaintSession');
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas'), antialias: false, alpha: false });
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const atlas = buildAtlas();
  let counter = 0;
  const make = (over: Partial<Parameters<typeof createPaintSession>[1]> = {}): PaintSession => {
    counter = 0;
    return createPaintSession(renderer, {
      side: SIDE, atlas, grid: GRID, normalDirection: 'opengl', material: MATERIAL, shapes: [{ index: 0, invert: false }],
      maps: { albedo: opaque(1), orm: opaque(2), height: noise(SIDE * SIDE, 3), normal: opaque(4) },
      random: () => { counter += 1; return (counter * 0.37) % 1; },
      ...over,
    });
  };
  const brush = (over: Partial<BrushParams> = {}): BrushParams => ({ ...updateBrushValue(updateBrushValue(DEFAULT_BRUSH, 'size', { value: 0.1 }), 'hardness', { value: 1 }), ...over });
  const drain = (session: PaintSession): number => { let steps = 0; while (session.step().more && steps < 1000) steps += 1; return steps; };
  const albedoOf = (session: PaintSession): Uint8Array => { const bytes = session.readPainted(); return bytes.albedo ?? new Uint8Array(0); };
  const initialAlbedo = opaque(1);
  const painted = (bytes: Uint8Array, x: number, row: number): boolean => bytes[(row * SIDE + x) * 4] !== initialAlbedo[(row * SIDE + x) * 4];
  const result: Record<string, unknown> = {};

  // a stroke: press, move, release; the stamps appear along the path, frame by frame
  {
    const session = make();
    session.setBrush(brush());
    session.pointerDown({ x: 0.2, y: 0.5 });
    session.pointerMove({ x: 0.8, y: 0.5 });
    session.pointerUp();
    const steps = drain(session);
    const bytes = albedoOf(session);
    result['strokePainted'] = [painted(bytes, 51, 128), painted(bytes, 128, 128), painted(bytes, 205, 128), painted(bytes, 128, 40)];
    result['strokeFlags'] = [session.canUndo(), session.canRedo(), session.hasStrokes()];
    result['strokeSteps'] = steps;
    session.dispose();
  }

  // the frame budget: a tiny budget draws one stamp per step and the stroke still completes
  {
    const session = make({ frameBudgetPixels: 1 });
    session.setBrush(brush());
    session.pointerDown({ x: 0.2, y: 0.5 });
    session.pointerMove({ x: 0.8, y: 0.5 });
    session.pointerUp();
    result['budgetSteps'] = drain(session);
    result['budgetPainted'] = painted(albedoOf(session), 205, 128);
    session.dispose();
  }

  // undo of a stroke, redo, and a new stroke clearing redo
  {
    const session = make();
    session.setBrush(brush());
    session.pointerDown({ x: 0.3, y: 0.3 }); session.pointerUp(); drain(session);
    const first = session.readPainted();
    session.pointerDown({ x: 0.7, y: 0.7 }); session.pointerUp(); drain(session);
    const second = session.readPainted();
    result['undoFlags'] = [session.canUndo(), session.canRedo()];
    result['undo'] = [session.undo(), differences(albedoOf(session), first.albedo!, 4).count];
    result['redo'] = [session.redo(), differences(albedoOf(session), second.albedo!, 4).count];
    session.undo();
    session.pointerDown({ x: 0.5, y: 0.2 }); session.pointerUp(); drain(session);
    result['redoCleared'] = session.canRedo();
    session.dispose();
  }

  // undo while a stroke is half drawn: the queued rest is dropped and what was drawn is undone (R37)
  {
    const session = make({ frameBudgetPixels: 1 });
    session.setBrush(brush());
    session.pointerDown({ x: 0.1, y: 0.5 });
    session.pointerMove({ x: 0.9, y: 0.5 });
    session.pointerUp();
    session.step(); session.step();
    const undone = session.undo();
    result['halfMore'] = session.step().more;
    session.pointerDown({ x: 0.9, y: 0.1 }); session.pointerUp(); drain(session); // reading needs one applied stroke: the corner it paints is excluded below
    result['halfUndo'] = [undone, differences(albedoOf(session), initialAlbedo, 4, { x0: 200, y0: 0, x1: 256, y1: 60 }).count];
    session.dispose();
  }

  // no shape chosen: a press does nothing
  {
    const session = make({ shapes: [] });
    session.pointerDown({ x: 0.5, y: 0.5 }); session.pointerUp();
    result['noShape'] = [drain(session), session.hasStrokes()];
    session.dispose();
  }

  // straight lines: the ghost is the commit, the marker moves to the end and the spacing carries on
  {
    const session = make();
    session.setBrush(brush());
    session.setLineMarker({ x: 0.2, y: 0.5 });
    const ghost = session.ghostLine({ x: 0.5, y: 0.5 });
    result['ghostCount'] = ghost.length;
    result['ghostPaintedNothing'] = !session.hasStrokes();
    session.commitLine({ x: 0.5, y: 0.5 });
    session.commitLine({ x: 0.8, y: 0.5 });
    drain(session);
    const bytes = albedoOf(session);
    result['lines'] = [painted(bytes, 51, 128), painted(bytes, 128, 128), painted(bytes, 205, 128), session.hasLineMarker()];
    result['lineUndo'] = [session.undo(), session.undo(), session.canUndo()];
    session.clearLineMarker();
    result['markerCleared'] = session.hasLineMarker();
    session.dispose();
  }

  // Done reads only the maps painted, and draws what is still queued
  {
    const session = make({ frameBudgetPixels: 1 });
    session.setBrush(brush());
    session.pointerDown({ x: 0.3, y: 0.5 }); session.pointerMove({ x: 0.7, y: 0.5 }); session.pointerUp();
    const plain = session.readPainted();
    result['plain'] = [plain.applied, plain.albedo !== undefined, plain.orm !== undefined, plain.height === undefined, plain.normal === undefined, painted(plain.albedo!, 179, 128)];
    session.setBrush(brush({ height: { on: true, level: 0.5, additive: false }, edgeBurn: { on: true, direction: 'raise', width: 2 } }));
    session.pointerDown({ x: 0.5, y: 0.8 }); session.pointerUp();
    const full = session.readPainted();
    result['full'] = [full.applied, full.height !== undefined, full.normal !== undefined];
    session.dispose();
  }

  // the same seeds give the same picture
  {
    const run = (): Uint8Array => {
      const session = make();
      session.setBrush(brush({ rotation: { ...DEFAULT_BRUSH.rotation, random: true } }));
      session.pointerDown({ x: 0.2, y: 0.4 }); session.pointerMove({ x: 0.8, y: 0.6 }); session.pointerUp();
      drain(session);
      const bytes = albedoOf(session);
      session.dispose();
      return bytes;
    };
    result['deterministicDiffs'] = differences(run(), run(), 4).count;
  }

  // the stamp cap of a stroke
  {
    const session = make({ strokeCapPixels: 1000 });
    session.setBrush(brush());
    session.pointerDown({ x: 0.1, y: 0.5 }); session.pointerMove({ x: 0.9, y: 0.5 }); session.pointerUp();
    drain(session);
    result['notice'] = session.notice();
    session.dispose();
  }

  result['glError'] = gl.getError();
  renderer.dispose();
  return result;
}
