import { useEffect, useRef } from 'react';
import type { DocumentChange, EditDocument } from '../document/EditDocument';
import type { DocumentEventName, InteractionEvent } from '../machine/interaction';
import type { DocumentCommand } from '../model/documentCommands';
import type { Point } from '../model/geometry';
import { encodeCanvasPng } from '../io/encodePng';
import { resizeBrushBy, type EditorSettings } from '../stroke/settings';
import { StrokeController, type StrokeEffects } from '../stroke/StrokeController';
import { bindStageInput } from './bindStageInput';
import { paintBrushGhost } from './brushGhost';
import { createStagePainter } from './stagePainter';
import { createStageView } from './stageView';

/** What the toolbar and the dialog can ask of the stage. Document commands are gated by the interaction machine (only when idle). */
export interface StageHandle {
  /** True when the machine lets this document or settings event through right now (not while dragging or panning). */
  accepts(name: DocumentEventName): boolean;
  run(command: DocumentCommand): void;
  fit(): void;
  zoom(factor: number): void;
  /** Paints anything still pending, then encodes the picture canvas as PNG. */
  flushAndEncode(): Promise<Blob>;
}

interface CanvasStageProps {
  doc: EditDocument;
  settings: EditorSettings;
  /** The document or its selection changed (the toolbar refreshes its enabled states). */
  onChanged: () => void;
  onBrushStep: (direction: 1 | -1) => void;
  /** Shift-move: the new brush size (whole pixels, already inside 1..256). */
  onBrushSize: (size: number) => void;
  handleRef: { current: StageHandle | null };
}

/**
 * The picture, the selection tint and the pointer wiring. Everything per frame is imperative (canvases, refs, one rAF); React only
 * mounts the two canvases (architecture D6-D9). Zoom and pan are a CSS transform, so they never touch a pixel.
 */
export function CanvasStage({ doc, settings, onChanged, onBrushStep, onBrushSize, handleRef }: CanvasStageProps): React.JSX.Element {
  const stageRef = useRef<HTMLDivElement>(null);
  const pictureRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ settings, onChanged, onBrushStep, onBrushSize });
  latest.current = { settings, onChanged, onBrushStep, onBrushSize };
  const ghostRef = useRef<HTMLDivElement>(null);
  const ghostUpdater = useRef<() => void>(() => undefined);
  useEffect(() => ghostUpdater.current(), [settings.tool, settings.brushSize]); // the outline follows the tool and the size at once

  useEffect(() => {
    const stage = stageRef.current;
    const picture = pictureRef.current;
    const overlay = overlayRef.current;
    const ghost = ghostRef.current;
    const pictureContext = picture?.getContext('2d') ?? null;
    const overlayContext = overlay?.getContext('2d') ?? null;
    if (stage === null || picture === null || overlay === null || pictureContext === null || overlayContext === null) return undefined;

    let pointer: Point | null = null;
    let sizeWhileResizing = latest.current.settings.brushSize; // the real-valued size of a Shift-move, so small movements are not lost to rounding
    const updateGhost = (): void => { if (ghost !== null) paintBrushGhost(ghost, view.current(), pointer, latest.current.settings, controller.interaction); };
    ghostUpdater.current = updateGhost;
    const view = createStageView(stage, [picture, overlay], doc, updateGhost);
    const controller = new StrokeController(doc, view.toImage);
    const painter = createStagePainter(doc, pictureContext, overlayContext, [picture, overlay], () => 1 / view.current().scale);

    const afterChange = (change: DocumentChange | null): void => {
      if (change === null) return;
      painter.apply(change);
      if (change.relayout) view.fit();
      painter.request();
      latest.current.onChanged();
    };
    const afterEvent = (effects: StrokeEffects): void => {
      painter.mark(effects.dirty);
      if (effects.dirtyAll) painter.markAll();
      if (effects.pan !== null) view.pan(effects.pan.x, effects.pan.y);
      if (effects.resize !== null) { sizeWhileResizing = resizeBrushBy(sizeWhileResizing, effects.resize); latest.current.onBrushSize(Math.round(sizeWhileResizing)); }
      if (controller.isIdle) painter.setBand(null);
      else if (effects.overlay !== null) painter.setBand(effects.overlay.rect);
      updateGhost();
      painter.request();
    };
    const send = (event: InteractionEvent): void => afterEvent(controller.handle(event, latest.current.settings));
    const accepts = (name: DocumentEventName): boolean => controller.handle({ t: name }, latest.current.settings).passThrough;
    const run: StageHandle['run'] = (command) => { if (accepts(command)) afterChange(doc.perform(command, latest.current.settings.colour)); };

    view.fit();
    painter.repaint();
    const observer = new ResizeObserver(() => view.followStageResize());
    observer.observe(stage);
    const unbind = bindStageInput({
      stage, view, send, accepts, run,
      settings: () => latest.current.settings,
      isIdle: () => controller.isIdle,
      keyPan: (dx, dy) => afterEvent({ ...IDLE_EFFECTS, pan: view.arrowPanOf(dx, dy) }), // R5
      pointAt: (stagePoint) => { pointer = stagePoint; },
      restartResize: () => { sizeWhileResizing = latest.current.settings.brushSize; },
      onChanged: () => latest.current.onChanged(),
      onBrushStep: (direction) => latest.current.onBrushStep(direction),
    });

    const handle: StageHandle = {
      accepts,
      run,
      fit: view.resetToFit,
      zoom: view.zoomAtCentre,
      flushAndEncode: () => { painter.repaint(); return encodeCanvasPng(picture); },
    };
    handleRef.current = handle;

    return () => {
      painter.cancel();
      observer.disconnect();
      unbind();
      if (handleRef.current === handle) handleRef.current = null;
    };
  }, [doc, handleRef]);

  return (
    <div ref={stageRef} className="reference-editor__stage" aria-label="Image canvas">
      <canvas ref={pictureRef} className="reference-editor__canvas" />
      <canvas ref={overlayRef} className="reference-editor__canvas reference-editor__canvas--overlay" />
      <div ref={ghostRef} className="reference-editor__ghost" aria-hidden="true" hidden />
    </div>
  );
}

const IDLE_EFFECTS: StrokeEffects = { dirty: [], dirtyAll: false, pan: null, resize: null, passThrough: false, overlay: null };
