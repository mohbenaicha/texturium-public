// What each tool answers, and when document commands pass: one table over every tool, through the machine and the stroke controller.
import { describe, expect, it } from 'vitest';
import { EditDocument } from '../../../src/referenceEditor/document/EditDocument';
import { INITIAL_INTERACTION, stepInteraction, type DocumentEventName, type InteractionState, type ToolId } from '../../../src/referenceEditor/machine/interaction';
import { createRaster } from '../../../src/referenceEditor/model/raster';
import { addRect } from '../../../src/referenceEditor/model/selectionMask';
import { StrokeController } from '../../../src/referenceEditor/stroke/StrokeController';

const P = { x: 4, y: 5 };
const Q = { x: 24, y: 5 };
const TABLE = [
  { tool: 'paint', resizes: true, escapeClears: false },
  { tool: 'selectBrush', resizes: true, escapeClears: true },
  { tool: 'selectRect', resizes: false, escapeClears: true },
] as const;
const COMMANDS = ['undo', 'redo', 'invert', 'fill', 'crop'] as const;
const GATED: DocumentEventName[] = [...COMMANDS, 'setTool', 'setColour', 'setBrushSize', 'apply', 'cancel'];

const idle: InteractionState = INITIAL_INTERACTION;
const hovering: InteractionState = { s: 'idle', spaceHeld: false, hover: P };
const spaceHeld: InteractionState = { s: 'idle', spaceHeld: true };
const panning: InteractionState = { s: 'panning', pointerId: 1, last: P };
const dragging = (tool: ToolId): InteractionState => ({ s: 'dragging', tool, pointerId: 1, last: P });

const selectedDocument = () => {
  const doc = EditDocument.create(createRaster(32, 32));
  addRect(doc.mask, 1, 1, 3, 3);
  return doc;
};
const controllerFor = (tool: ToolId) => {
  const doc = selectedDocument();
  const controller = new StrokeController(doc, (p) => p);
  const settings = { tool, colour: 0xff000000, brushSize: 4 };
  return { doc, handle: (event: Parameters<StrokeController['handle']>[0]) => controller.handle(event, settings) };
};

describe('tool table (reference-editor R6, R10)', () => {
  it.each(TABLE)('R6 $tool: Shift-move resizes the brush: $resizes', ({ tool, resizes }) => {
    const step = stepInteraction(hovering, { t: 'move', pointerId: 1, p: Q, shift: true }, { tool, hasSelection: false });
    expect(step).toEqual({ state: { ...hovering, hover: Q }, effect: resizes ? 'resizeBrush' : 'none' });

    const { handle } = controllerFor(tool);
    handle({ t: 'move', pointerId: 1, p: P });
    expect(handle({ t: 'move', pointerId: 1, p: Q, shift: true }).resize).toBe(resizes ? Q.x - P.x : null);
  });

  it.each(TABLE)('R10 $tool: Escape with a selection clears it: $escapeClears', ({ tool, escapeClears }) => {
    expect(stepInteraction(idle, { t: 'escape' }, { tool, hasSelection: true }).effect).toBe(escapeClears ? 'clearSelection' : 'none');
    expect(stepInteraction(idle, { t: 'escape' }, { tool, hasSelection: false }).effect).toBe('none');

    const { doc, handle } = controllerFor(tool);
    expect(handle({ t: 'escape' }).dirtyAll).toBe(escapeClears);
    expect(doc.hasSelection).toBe(!escapeClears);
  });

  it.each(TABLE)('R10 $tool: every document command and setting passes while idle and is refused while dragging or panning', ({ tool }) => {
    const ctx = { tool, hasSelection: true };
    for (const t of GATED) {
      for (const state of [idle, hovering, spaceHeld]) expect(stepInteraction(state, { t }, ctx), t).toEqual({ state, effect: 'passThrough' });
      for (const state of [dragging(tool), panning]) expect(stepInteraction(state, { t }, ctx), t).toEqual({ state, effect: 'none' });
    }

    const { handle } = controllerFor(tool);
    for (const t of COMMANDS) expect(handle({ t }).passThrough, t).toBe(true);
    handle({ t: 'down', button: 0, pointerId: 1, p: P });
    for (const t of COMMANDS) expect(handle({ t }).passThrough, t).toBe(false);
  });
});
