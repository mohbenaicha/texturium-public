import { useEffect, useRef, useState } from 'react';
import type { StoreApi } from 'zustand';
import type { BakeResult, EngineError, Result, SetImages } from '../../engine';
import { Button, LoadingOverlay, Spinner, Toggle } from '../../../ui-kit';
import type { ModeSession } from '../modeSession';
import { modeStore, type ModeState } from '../modeStore';
import { SET_KIND_WORDING } from '../setKindWording';
import { useSessionSnapshot } from '../useSessionSnapshot';
import { BrushSliders } from './BrushSliders';
import { MaskOpacitySlider } from './MaskOpacitySlider';
import { MaxAngleSlider } from './MaxAngleSlider';
import { ModeIndicator } from './ModeIndicator';
import { OperationToggle } from './OperationToggle';
import { ResetDialog } from './ResetDialog';
import { useModeSelector } from './useModeSelector';
import { useSessionProgress } from './useSessionProgress';
import './ProjectionToolbar.css';

interface ProjectionToolbarProps {
  session: ModeSession;
  store?: StoreApi<ModeState>;
  bakeSizePx: number;
  closeOpenStroke: () => void; // ends a brush stroke or drag that is still open (the tools own it)
  onEdited: () => void; // after a Reset, like after a stroke
  onExit: () => Promise<void>;
  /** Asked at the bake's size, once per bake: the texels under hidden triangles (mesh edit R30), or null when nothing is hidden. The bake never writes them. */
  hiddenTexelsFor?: (sizePx: number) => Uint8Array | null;
  /** The finished bake with the hidden-texel mask it was made with (the app needs both to store masks, mask-mode R11). */
  onBake: (result: BakeResult, hiddenTexels: Uint8Array | null) => Promise<void>;
  /** Asked before the bake starts (mask-mode R13: "Replace the current material masks?"); false leaves everything as it is. */
  confirmBake?: () => Promise<boolean>;
  /** Run after Bake is confirmed (upscale R5, R9): the images to bake with, `{}` for the set's own, or null to bake nothing. */
  prepareBake?: () => Promise<{ images?: SetImages } | null>;
  /** Resolves once the page has been drawn (R29): the Baking overlay is on screen before the engine blocks the page. */
  waitForPaint?: () => Promise<void>;
  onError: (error: EngineError) => void;
  onBusyChange?: (busy: boolean) => void; // true from the click on Exit or Bake, false once the app has settled it (the view blocks input meanwhile)
  locked?: boolean; // the app is leaving for another view: every button is off, like during Exit
}

const DEBUG_ON_HINT = 'Turn off Debug view to see it.'; // the debug view replaces the blend the existing view draws on (mode R39)

// R6-R8, R13, R14, R26, R28, R29: the floating toolbar, a column of compact rows at the bottom right of the free part of the viewport (layout in ProjectionToolbar.css).
export function ProjectionToolbar({ session, store = modeStore, bakeSizePx, closeOpenStroke, onEdited, onExit, hiddenTexelsFor, onBake, confirmBake, prepareBake, waitForPaint, onError, onBusyChange, locked: appLocked = false }: ProjectionToolbarProps): React.JSX.Element {
  const mode = useModeSelector(store, (state) => state.mode);
  const operation = useModeSelector(store, (state) => state.operation);
  const brush = useModeSelector(store, (state) => state.brush);
  const activeLayers = useModeSelector(store, (state) => state.activeLayers);
  const snapshot = useSessionSnapshot(session);
  const progress = useSessionProgress(session);
  const [resetOpen, setResetOpen] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [baking, setBaking] = useState(false);
  const [covering, setCovering] = useState(false); // R29: the Baking overlay, from the answered questions until the app has applied the bake
  const [fillGaps, setFillGaps] = useState(false); // mode R40: off at every entry, never kept

  const wording = SET_KIND_WORDING[snapshot.kind];
  const phase = snapshot.phase;
  // R30: from the click on Exit or Bake until the app has handled it, nothing may edit (the app is about to save and dispose the session).
  const locked = appLocked || exiting || baking || phase === 'baking';
  const editable = phase === 'ready' && !locked;
  const working = phase === 'rebuilding' || phase === 'baking';
  const state = store.getState();

  const latestCloseOpenStroke = useRef(closeOpenStroke);
  latestCloseOpenStroke.current = closeOpenStroke;
  useEffect(() => {
    if (working) latestCloseOpenStroke.current(); // R28, R29: a stroke cannot go on while the session rebuilds or bakes
  }, [working]);
  useEffect(() => {
    if (!editable) setResetOpen(false); // R28: a warning left open while the session rebuilds must not act afterwards
  }, [editable]);

  const reset = (layers: number[] | 'all'): void => {
    setResetOpen(false);
    if (!editable) return;
    closeOpenStroke(); // a drag still open must not become part of the Reset's undo entry
    const begun = session.beginStroke();
    if (!begun.ok) return onError(begun.error);
    const results: Result<void>[] = layers === 'all' ? [session.resetAll()] : layers.map((layer) => session.resetLayer(layer));
    session.endStroke();
    for (const result of results) {
      if (!result.ok) {
        onError(result.error);
        break;
      }
    }
    onEdited();
  };

  const activeIndexes = activeLayers.flatMap((active, index) => (active ? [index] : []));

  const exit = async (): Promise<void> => {
    closeOpenStroke();
    setExiting(true);
    onBusyChange?.(true);
    try {
      await onExit();
    } finally {
      setExiting(false);
      onBusyChange?.(false);
    }
  };

  const bake = async (): Promise<void> => {
    closeOpenStroke();
    if (confirmBake !== undefined && !(await confirmBake())) return; // declined: nothing changes and the projection stays open (mask-mode R13)
    setBaking(true);
    onBusyChange?.(true);
    try {
      const prepared = prepareBake === undefined ? {} : await prepareBake();
      if (prepared === null) return;
      setCovering(true);
      if (waitForPaint !== undefined) await waitForPaint();
      const hiddenTexels = hiddenTexelsFor?.(bakeSizePx) ?? null;
      const result = await session.bake({ sizePx: bakeSizePx, fill: fillGaps, hiddenTexels, ...(prepared.images === undefined ? {} : { images: prepared.images }) });
      if (result.ok) await onBake(result.value, hiddenTexels);
      else onError(result.error);
    } finally {
      setCovering(false);
      setBaking(false);
      onBusyChange?.(false);
    }
  };

  const changeMaskOpacity = (opacity: number): void => {
    const result = session.setMaskOpacity(opacity);
    if (!result.ok) onError(result.error);
  };

  // R38: applied once per gesture (the slider commits on release); the app autosaves it like a stroke (R30).
  const changeMaxAngle = (degrees: number): void => {
    const result = session.setMaxAngle(degrees);
    if (result.ok) onEdited();
    else onError(result.error);
  };

  const changeDebug = (on: boolean): void => {
    const result = session.setDebugProjection(on);
    if (result.ok) state.setDebugOn(on);
    else onError(result.error);
  };

  const changeExisting = (on: boolean): void => {
    const result = session.setExistingView(on);
    if (!result.ok) onError(result.error);
  };

  return (
    <>
      {locked && <div className="projection-toolbar__blocker" data-testid="projection-blocker" />}
      <div className="projection-toolbar" role="toolbar" aria-label="Projection tools">
        <div className="projection-toolbar__row" data-tutorial="blend-mode">
          <span className="projection-toolbar__label">Blend mode</span>
          <ModeIndicator mode={mode} onChange={() => state.toggleMode()} disabled={locked} />
          {wording.badge !== null && <span className="projection-toolbar__badge">{wording.badge}</span>}
        </div>
        <OperationToggle mode={mode} operation={operation} kind={snapshot.kind} onSelect={(next) => state.selectOperation(next)} disabled={!editable} />
        {/* R6: Layer mode keeps this space (the same rows, unseen and out of reach), so the toolbar does not change height when the mode does. */}
        <div className="projection-toolbar__sliders" data-tutorial="brush-sliders" {...(mode === 'brush' ? {} : { 'data-placeholder': '', 'aria-hidden': true, inert: true })}>
          <BrushSliders brush={brush} kind={snapshot.kind} onChange={(patch) => state.setBrush(patch)} disabled={!editable || mode !== 'brush'} />
        </div>
        {wording.hasMaskOpacity && (
          <div data-tutorial="mask-opacity">
            <MaskOpacitySlider opacity={snapshot.maskOpacity} hasUnderlay={snapshot.underlay} onChange={changeMaskOpacity} disabled={!editable} />
          </div>
        )}
        {/* R38: the same place, a different value per mode; keyed so a drag in one never carries into the other. */}
        <div data-tutorial="max-angle">
          {mode === 'brush' ? (
            <MaxAngleSlider key="brush" appliesTo="brush" degrees={brush.maxAngleDeg} onChange={(maxAngleDeg) => state.setBrush({ maxAngleDeg })} disabled={!editable} />
          ) : (
            <MaxAngleSlider key="set" appliesTo="set" degrees={snapshot.maxAngleDeg} onChange={changeMaxAngle} disabled={!editable} />
          )}
        </div>
        <Toggle tutorial="blend-switches" label="Debug view"hint="Colours each projection layer so you can see which one covers where." checked={snapshot.debugOn} onChange={changeDebug} disabled={!editable} dense />
        <Toggle
          label={wording.existingLabel}
          hint={snapshot.debugOn ? DEBUG_ON_HINT : snapshot.existingAvailable ? wording.existingShownHint : wording.existingMissingHint}
          checked={snapshot.existingOn}
          onChange={changeExisting}
          disabled={!editable || !snapshot.existingAvailable || snapshot.debugOn}
          dense
        />
        <Toggle label="Fill gaps" hint={wording.fillGapsHint} checked={fillGaps} onChange={setFillGaps} disabled={!editable} dense />
        <div className="projection-toolbar__actions" data-tutorial="blend-finish">
          <Button disabled={!editable} onClick={() => setResetOpen(true)}>
            Reset
          </Button>
          <Button disabled={locked} loading={exiting} onClick={() => void exit()}>
            Exit
          </Button>
          <Button variant="primary" disabled={!editable} loading={baking} onClick={() => void bake()}>
            {wording.bakeLabel}
          </Button>
        </div>
        {phase === 'rebuilding' && (
          <div className="projection-toolbar__progress" role="status" data-testid="projection-progress">
            <Spinner decorative />
            <span>{progress === null ? 'Rebuilding graphics...' : `${progress.phase} ${Math.round(progress.fraction * 100)}%`}</span>
          </div>
        )}
      </div>
      {covering && <LoadingOverlay label="Baking" progress={progress?.fraction ?? 0} />}
      <ResetDialog open={resetOpen} activeLayerCount={activeIndexes.length} onResetActive={() => reset(activeIndexes)} onResetAll={() => reset('all')} onCancel={() => setResetOpen(false)} />
    </>
  );
}
