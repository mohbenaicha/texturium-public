import { WebGLRenderer } from 'three';
import { createCloneEngine } from '../../src/materialgen/compositing/clone/createCloneEngine';
import type { PaintSession } from '../../src/materialgen/compositing/session/createPaintSession';
import { buildAtlas, differences, GRID, MATERIAL, noise, SIDE, type Bytes } from './paintStampsHarness';

// Clone T5a (specs/materialgen/clone/architecture.md C4, C5): the engine's whole lift, move, confirm, discard and undo flow on real WebGL2.

const opaque = (seed: number): Bytes => { const out = noise(SIDE * SIDE * 4, seed); for (let index = 3; index < out.length; index += 4) out[index] = 255; return out; };

export async function cloneEngineFixture() {
  const { createPaintSession } = await import('../../src/materialgen/compositing/session/createPaintSession');
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas'), antialias: false, alpha: false });
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const atlas = buildAtlas();
  const makeSession = (): PaintSession => createPaintSession(renderer, {
    side: SIDE, atlas, grid: GRID, normalDirection: 'opengl', material: MATERIAL, shapes: [{ index: 0, invert: false }],
    maps: { albedo: opaque(1), orm: opaque(2), height: noise(SIDE * SIDE, 3), normal: opaque(4) }, random: () => 0.5,
  });
  const maps = (session: PaintSession) => [session.painter.readBytes('albedo'), session.painter.readBytes('orm'), session.painter.readBytes('height'), session.painter.readBytes('normal')];
  const changed = (a: Uint8Array[], b: Uint8Array[]): boolean[] => a.map((bytes, index) => differences(bytes, b[index]!, index === 2 ? 1 : 4).count > 0);
  const result: Record<string, unknown> = {};

  const session = makeSession();
  const engine = createCloneEngine({ renderer, session, size: () => 0.2 });
  const start = maps(session);

  result['initial'] = [engine.state().phase, engine.flags().canClone, engine.maskTexture() === null];
  engine.send({ type: 'clone' });
  result['cloneWithoutHighlight'] = engine.state().phase; // R6: nothing happens

  engine.paintHighlight([{ x: 0.3, y: 0.3, size: 0.2 }]);
  result['highlighted'] = [engine.flags().canClone, engine.maskTexture() !== null];

  engine.send({ type: 'clone' });
  result['floating'] = [engine.state().phase, engine.flags().canConfirm, engine.floating() !== null, engine.placement()?.scale];

  engine.send({ type: 'confirm' });
  result['unmovedConfirm'] = [engine.state().phase, session.canUndo()]; // R12: nothing to write

  const placed = engine.placement()!;
  engine.setPlacement({ ...placed, cx: placed.cx + 0.4 });
  result['moved'] = [engine.flags().canConfirm, engine.placement()!.cx > placed.cx];

  engine.setSettings({ strength: 0 });
  result['strengthZero'] = engine.flags().canConfirm;
  engine.setSettings({ strength: 1 });
  result['strengthBack'] = engine.flags().canConfirm;

  engine.setSettings({ hardness: 0 }); // the fade is recomputed while floating
  result['fadeAfterHardness'] = engine.floating() !== null;
  engine.setPlacement({ ...engine.placement()!, scale: 1000 }); // clamped by R9a
  result['scaleCapped'] = engine.placement()!.scale <= 10 && engine.placement()!.scale >= 0.25;
  engine.setPlacement({ ...engine.placement()!, scale: 1 });

  // Esc on a floating copy discards it and writes nothing; the highlight stays
  engine.send({ type: 'escape' });
  result['escapeDiscards'] = [engine.state().phase, engine.floating() === null, engine.state().hasHighlight, changed(maps(session), start), session.canUndo()];

  // lift again, move, confirm: one undo step, the highlight kept, every map but AO changed
  engine.send({ type: 'clone' });
  engine.setPlacement({ ...engine.placement()!, cx: engine.placement()!.cx + 0.4 });
  const orm = maps(session)[1]!;
  engine.send({ type: 'confirm' });
  const confirmed = engine.takeConfirmResult();
  const after = maps(session);
  const aoUnchanged = after[1]!.every((value, index) => index % 4 !== 0 || value === orm[index]);
  result['confirmed'] = [confirmed, engine.state().phase, engine.state().hasHighlight, engine.floating() === null, changed(after, start), aoUnchanged, session.canUndo(), session.readPainted().applied];

  session.undo();
  result['undone'] = [changed(maps(session), start), session.canUndo(), session.canRedo()];
  session.redo();
  result['redone'] = changed(maps(session), start);

  // Esc with the copy gone clears the highlight; leaving the mode drops everything
  engine.send({ type: 'escape' });
  result['highlightCleared'] = [engine.state().hasHighlight, engine.flags().canClone];
  engine.paintHighlight([{ x: 0.7, y: 0.7, size: 0.1 }]);
  engine.send({ type: 'clone' });
  engine.send({ type: 'modeLeft' });
  result['left'] = [engine.state().phase, engine.state().hasHighlight, engine.floating() === null];

  // a highlight larger than the picture's diagonal is refused (R6)
  engine.paintHighlight([{ x: 0.5, y: 0.5, size: 1 }]);
  result['tooLarge'] = [engine.state().liftable, engine.flags().canClone];

  engine.dispose();
  session.dispose();
  result['glError'] = gl.getError();
  renderer.dispose();
  return result;
}
