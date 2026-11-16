import { Color, NoColorSpace, WebGLRenderer } from 'three';
import { DEFAULT_BRUSH, updateBrushValue, type BrushParams } from '../../src/materialgen/compositing/plan/brushParams';
import type { PaintSession } from '../../src/materialgen/compositing/session/createPaintSession';
import type { TexelRect } from '../../src/materialgen/compositing/gpu/stampGeometry';
import { buildAtlas, differences, GRID, MATERIAL, noise, SIDE, stamp, type Bytes } from './paintStampsHarness';

// Clone T2 (specs/materialgen/clone/architecture.md C2, C3): the placement port, the normal override target and the journal on real WebGL2.

const opaque = (seed: number): Bytes => { const out = noise(SIDE * SIDE * 4, seed); for (let index = 3; index < out.length; index += 4) out[index] = 255; return out; };
const REGION: TexelRect = { x0: 64, y0: 64, x1: 128, y1: 128 };

export async function clonePlacementFixture() {
  const { createPaintSession } = await import('../../src/materialgen/compositing/session/createPaintSession');
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas'), antialias: false, alpha: false });
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const atlas = buildAtlas();
  const maps = () => ({ albedo: opaque(1), orm: opaque(2), height: noise(SIDE * SIDE, 3), normal: opaque(4) });
  const make = (over: Partial<Parameters<typeof createPaintSession>[1]> = {}): PaintSession => createPaintSession(renderer, {
    side: SIDE, atlas, grid: GRID, normalDirection: 'opengl', material: MATERIAL, shapes: [{ index: 0, invert: false }], maps: maps(), random: () => 0.5, ...over,
  });
  const brush = (over: Partial<BrushParams> = {}): BrushParams => ({ ...updateBrushValue(updateBrushValue(DEFAULT_BRUSH, 'size', { value: 0.1 }), 'hardness', { value: 1 }), ...over });
  const normalAt = (bytes: Uint8Array, x: number, row: number): number[] => Array.from(bytes.subarray((row * SIDE + x) * 4, (row * SIDE + x) * 4 + 4));

  // a draw that changes every journaled kind inside REGION: a stamp with height and edge burn (albedo, orm, height, slope) and a flat copied normal (override)
  const drawEverything = (session: PaintSession) => (): TexelRect => {
    const painter = session.painter;
    painter.paint([stamp({ x: 0.375, y: 0.625, size: 0.2 })], { material: MATERIAL, height: { mode: 'replace', value: 0.9 }, edgeBurn: { direction: 'raise', width: 2 } });
    const target = painter.journalTarget('override')!;
    target.scissor.set(REGION.x0, REGION.y0, REGION.x1 - REGION.x0, REGION.y1 - REGION.y0); // set before the target is bound: three reads it then
    target.scissorTest = true;
    renderer.setRenderTarget(target);
    renderer.setClearColor(new Color().setRGB(0.5, 0.5, 1, NoColorSpace), 1); // an opaque flat normal (0, 0, 1), premultiplied
    renderer.clear();
    target.scissorTest = false;
    renderer.setRenderTarget(null);
    return REGION;
  };
  // every map as the painter holds it now (Done's readPainted leaves out maps an undo took away from the log)
  const all = (session: PaintSession) => ({ albedo: session.painter.readBytes('albedo'), orm: session.painter.readBytes('orm'), height: session.painter.readBytes('height'), normal: session.painter.readBytes('normal') });
  const result: Record<string, unknown> = {};

  // one placement is one undo step; Undo restores every kind byte for byte, Redo puts it back
  {
    const session = make();
    session.setBrush(brush());
    const before = all(session);
    const placed = session.applyPlacement({ maps: ['albedo', 'rough', 'metal', 'height', 'normal'], rects: [REGION], kinds: ['albedo', 'orm', 'height', 'slope', 'override'], draw: drawEverything(session) });
    const after = all(session);
    result['placed'] = [placed?.undoable, session.canUndo(), session.hasStrokes()];
    result['placementCoverage'] = [session.readPainted().applied, normalAt(after.normal, 96, 160)]; // row 160 from the top is inside the region (texture rows 64-128 from the bottom)
    result['changedAfter'] = [differences(after.albedo, before.albedo, 4).count > 0, differences(after.height, before.height, 1).count > 0, differences(after.normal, before.normal, 4).count > 0];
    const undone = session.undo();
    const restored = all(session);
    result['undo'] = [undone, differences(restored.albedo, before.albedo, 4).count, differences(restored.orm, before.orm, 4).count, differences(restored.height, before.height, 1).count, differences(restored.normal, before.normal, 4).count];
    result['redo'] =[session.redo(), differences(all(session).albedo, after.albedo, 4).count, differences(all(session).normal, after.normal, 4).count];
    session.dispose();
  }

  // a queued stroke is finished before the placement, and the two undo in the order made; a draw that draws nothing leaves no entry
  {
    const session = make({ frameBudgetPixels: 1 });
    session.setBrush(brush());
    session.pointerDown({ x: 0.1, y: 0.1 }); session.pointerMove({ x: 0.9, y: 0.1 }); session.pointerUp(); // queued, not stepped
    session.applyPlacement({ maps: ['albedo', 'rough', 'metal', 'height', 'normal'], rects: [REGION], kinds: ['albedo', 'orm', 'height', 'slope', 'override'], draw: drawEverything(session) });
    result['drainedFirst'] = session.step().more;
    result['order'] = [session.undo(), session.undo(), session.undo()];
    const empty = make();
    result['nothingDrawn'] = [empty.applyPlacement({ maps: ['albedo'], rects: [REGION], kinds: ['albedo'], draw: () => null }), empty.canUndo()];
    empty.dispose();
    session.dispose();
  }

  // a stroke still open refuses a placement
  {
    const session = make();
    session.setBrush(brush());
    session.pointerDown({ x: 0.5, y: 0.5 });
    result['openRefuses'] = session.applyPlacement({ maps: ['albedo'], rects: [REGION], kinds: ['albedo'], draw: () => REGION });
    session.pointerUp();
    session.dispose();
  }

  // four corner copies save four rectangles, not a picture-wide union: an undoable placement inside a tiny journal budget (clone R16, review finding 2)
  {
    const corners: TexelRect[] = [{ x0: 0, y0: 0, x1: 16, y1: 16 }, { x0: 240, y0: 0, x1: 256, y1: 16 }, { x0: 0, y0: 240, x1: 16, y1: 256 }, { x0: 240, y0: 240, x1: 256, y1: 256 }];
    const tiny = { pageSlots: { columns: 2, rows: 2 }, budgetBytes: 65536 }; // four albedo tiles, nothing more
    const apart = make({ journal: tiny });
    result['cornerRects'] = [apart.applyPlacement({ maps: ['albedo'], rects: corners, kinds: ['albedo'], draw: () => ({ x0: 0, y0: 0, x1: SIDE, y1: SIDE }) })?.undoable, apart.canUndo()];
    const union = make({ journal: tiny });
    result['unionTooLarge'] = [union.applyPlacement({ maps: ['albedo'], rects: [{ x0: 0, y0: 0, x1: SIDE, y1: SIDE }], kinds: ['albedo'], draw: () => ({ x0: 0, y0: 0, x1: SIDE, y1: SIDE }) })?.undoable, union.canUndo(), union.notice()];
    apart.dispose();
    union.dispose();
  }

  // maps that do not exist are not made by looking: the override and height appear only through ensureTargets
  {
    const session = make({ maps: { albedo: opaque(1), orm: opaque(2) } });
    const painter = session.painter;
    const looked = [painter.hasMap('height'), painter.hasMap('normal'), painter.journalTarget('override'), session.textures().normal];
    painter.ensureTargets(['override']);
    result['lazyTargets'] = [looked.map((entry) => entry === null ? 'null' : String(entry)), painter.hasMap('normal'), painter.journalTarget('override') !== null, session.textures().normal !== null, painter.hasMap('height')];
    session.dispose();
  }

  // the normal sign of a DirectX map is reported to the clone modules
  {
    const dx = make({ normalDirection: 'directx' });
    result['ySign'] = [dx.painter.normalYSign, make().painter.normalYSign];
    dx.dispose();
  }

  result['glError'] = gl.getError();
  renderer.dispose();
  return result;
}
