import type { DocumentEventName, InteractionEvent } from '../machine/interaction';
import type { DocumentCommand } from '../model/documentCommands';
import type { Point } from '../model/geometry';
import { TOOL_TRAITS } from '../model/toolTraits';
import type { EditorSettings } from '../stroke/settings';
import { keyActionOf } from './keymap';
import type { StageView } from './stageView';
import { wheelFactor } from './viewMath';

/** What the bound events act on. Every function is asked at event time, so it sees the latest settings and callbacks. */
export interface StageInputTargets {
  stage: HTMLElement;
  view: Pick<StageView, 'toStage' | 'refreshStageRect' | 'zoom'>;
  settings: () => EditorSettings;
  isIdle: () => boolean;
  /** Runs one event through the stroke controller and shows what it did. */
  send: (event: InteractionEvent) => void;
  /** True when the machine lets this document or settings event through now. */
  accepts: (name: DocumentEventName) => boolean;
  run: (command: DocumentCommand) => void;
  /** One arrow-key step in the direction (dx, dy). */
  keyPan: (dx: number, dy: number) => void;
  /** Where the brush ring belongs; null when the pointer left the stage. */
  pointAt: (stagePoint: Point | null) => void;
  /** A move that is not a Shift-move resize: the next resize starts from the current size. */
  restartResize: () => void;
  onChanged: () => void;
  onBrushStep: (direction: 1 | -1) => void;
}

const isControl = (target: EventTarget | null): boolean => target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
const isButton = (target: EventTarget | null): boolean => target instanceof HTMLElement && target.tagName === 'BUTTON';

/** Binds the stage's pointer and wheel events and the window's key and blur events; returns the function that removes them all. */
export function bindStageInput(targets: StageInputTargets): () => void {
  const { stage, view, send } = targets;

  const onDown = (event: PointerEvent): void => {
    if (event.button === 1) event.preventDefault();
    view.refreshStageRect();
    stage.setPointerCapture(event.pointerId);
    targets.pointAt(view.toStage(event));
    send({ t: 'down', button: event.button, pointerId: event.pointerId, p: view.toStage(event) });
  };
  const onMove = (event: PointerEvent): void => {
    const resizing = event.shiftKey && TOOL_TRAITS[targets.settings().tool].usesBrushSize && targets.isIdle();
    if (!resizing) { targets.pointAt(view.toStage(event)); targets.restartResize(); } // Shift-move: the ring stays where it was and only changes size
    const samples = event.getCoalescedEvents?.() ?? [];
    for (const sample of samples.length > 0 ? samples : [event]) send({ t: 'move', pointerId: event.pointerId, p: view.toStage(sample), shift: event.shiftKey });
  };
  const onUp = (event: PointerEvent): void => {
    send({ t: 'up', pointerId: event.pointerId });
    if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
    targets.onChanged();
  };
  const onLeave = (): void => { targets.pointAt(null); send({ t: 'leave' }); };
  const onCancel = (event: PointerEvent): void => { send({ t: 'pointercancel', pointerId: event.pointerId }); targets.onChanged(); };
  const onWheel = (event: WheelEvent): void => { event.preventDefault(); view.zoom(wheelFactor(event.deltaY), view.toStage(event)); };
  const onContextMenu = (event: Event): void => event.preventDefault();
  const onBlur = (): void => { send({ t: 'blur' }); targets.onChanged(); };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.code === 'Space') {
      if (isControl(event.target) || isButton(event.target)) return;
      event.preventDefault();
      if (!event.repeat) send({ t: 'spaceDown' });
      return;
    }
    if (isControl(event.target)) return;
    const action = keyActionOf(event);
    if (action === null) return;
    event.preventDefault();
    switch (action) {
      case 'undo': case 'redo': targets.run(action); return;
      case 'brushSmaller': if (targets.accepts('setBrushSize')) targets.onBrushStep(-1); return;
      case 'brushLarger': if (targets.accepts('setBrushSize')) targets.onBrushStep(1); return;
      case 'escape': send({ t: 'escape' }); targets.onChanged(); return;
      case 'panLeft': targets.keyPan(1, 0); return;
      case 'panRight': targets.keyPan(-1, 0); return;
      case 'panUp': targets.keyPan(0, 1); return;
      case 'panDown': targets.keyPan(0, -1); return;
    }
  };
  const onKeyUp = (event: KeyboardEvent): void => { if (event.code === 'Space') send({ t: 'spaceUp' }); };

  stage.addEventListener('pointerdown', onDown);
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerup', onUp);
  stage.addEventListener('pointercancel', onCancel);
  stage.addEventListener('pointerleave', onLeave);
  stage.addEventListener('wheel', onWheel, { passive: false });
  stage.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  return () => {
    stage.removeEventListener('pointerdown', onDown);
    stage.removeEventListener('pointermove', onMove);
    stage.removeEventListener('pointerup', onUp);
    stage.removeEventListener('pointercancel', onCancel);
    stage.removeEventListener('pointerleave', onLeave);
    stage.removeEventListener('wheel', onWheel);
    stage.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
  };
}
