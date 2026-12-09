import { useEffect, useMemo, useRef, useState } from 'react';
import type { StoreApi } from 'zustand';
import { Vector3 } from 'three';
import type { BakeResult, EngineError, SetImages } from '../../engine';
import { createModePointer } from '../input/attachModePointer';
import { applyEntryLayers } from '../input/applyEntryLayers';
import { attachModeKeys } from '../input/handleModeKeys';
import { attachAltMenuGuard } from '../input/preventAltMenu';
import type { ModeSession, ModeViewport } from '../modeSession';
import { LAYER_COUNT, modeStore, type ModeState } from '../modeStore';
import { useSessionSnapshot } from '../useSessionSnapshot';
import { BrushCursor } from './BrushCursor';
import { LayerBadges } from './LayerBadges';
import { ProjectionToolbar } from './ProjectionToolbar';
import type { LayerViewSnapshot } from './ProjectionsTab';
import { useDisplayMaterial } from './useDisplayMaterial';

interface ProjectionModeViewProps {
  session: ModeSession;
  viewport: ModeViewport;
  layers: readonly LayerViewSnapshot[]; // the six core cameras, in layer order
  bakeSizePx: number;
  onEdited: () => void; // after a closed stroke, layer drag or Reset (the app autosaves)
  onExit: () => Promise<void>; // the app saves and disposes the session
  hiddenTexelsFor?: (sizePx: number) => Uint8Array | null; // the texels under hidden triangles at the bake's size (mesh edit R30)
  onBake: (result: BakeResult, hiddenTexels: Uint8Array | null) => Promise<void>;
  confirmBake?: () => Promise<boolean>; // asked before the bake starts (mask-mode R13)
  prepareBake?: () => Promise<{ images?: SetImages } | null>; // the images to bake with, or null for no bake (upscale R5)
  waitForPaint?: () => Promise<void>; // resolves once the Baking overlay is drawn (R29)
  onError: (error: EngineError) => void;
  inputLocked?: boolean; // the app is saving this set to leave for another view: nothing may edit meanwhile (R30)
  store?: StoreApi<ModeState>;
  clock?: Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'>;
}

/**
 * Projection mode over the viewport (mode R2-R4, R10, R11, R15, R18, R20, R26-R30): the toolbar, layer badges (active fill, gold proximity outline) and brush cursor,
 * with the keys, the pointer router and the display material attached while it is mounted. Mounting runs the entry step; unmounting closes any
 * open stroke. The app places it where the canvas is and shows `ProjectionsTab` beside it.
 */
export function ProjectionModeView({ session, viewport, layers, bakeSizePx, onEdited, onExit, hiddenTexelsFor, onBake, confirmBake, prepareBake, waitForPaint, onError, inputLocked = false, store = modeStore, clock = window }: ProjectionModeViewProps): React.JSX.Element {
  const { phase } = useSessionSnapshot(session);
  const [pending, setPending] = useState(0); // Exit or Bake handled by the app and not finished (R30)
  const blocked = phase === 'baking' || pending > 0 || inputLocked;

  // The tools and key handlers outlive a render: they read the latest callbacks and blocked flag from here.
  const latest = useRef({ session, onEdited, onError, blocked, layers });
  latest.current = { session, onEdited, onError, blocked, layers };

  const handle = viewport.handle;
  const pointer = useMemo(() => {
    // A stroke the old session still has open when the view moves to another one ends there and tells the app nothing: the app replaced and saved that session.
    const isCurrent = (): boolean => latest.current.session === session;
    return createModePointer({
      store,
      session,
      handle,
      clock,
      onEdited: () => isCurrent() && latest.current.onEdited(),
      onError: (error) => isCurrent() && latest.current.onError(error),
      isBlocked: () => latest.current.blocked,
      redraw: () => viewport.invalidate(),
    });
  }, [store, session, handle, clock, viewport]);
  const viewDirections = useMemo(() => layers.map((layer) => layer.viewDirection), [layers]);

  // R27, R4: entering a set (or moving to another session) activates only the layer nearest the orbit camera.
  useEffect(() => {
    const direction = viewport.camera.getWorldDirection(new Vector3());
    const result = applyEntryLayers({ store, session, orbitViewDirection: { x: direction.x, y: direction.y, z: direction.z }, viewDirections: latest.current.layers.map((layer) => layer.viewDirection), enabledLayers: session.getSnapshot().enabledLayers, kind: session.getSnapshot().kind });
    if (!result.ok) latest.current.onError(result.error);
    // Only the session decides entry: the camera moving later is not a new entry.
  }, [store, session]);

  useDisplayMaterial(session, viewport);
  useEffect(() => pointer.attach(handle.canvasElement), [pointer, handle]);
  useEffect(() => attachModeKeys(document, { store, session, isBlocked: () => latest.current.blocked }), [store, session]);
  useEffect(() => attachAltMenuGuard(document), []);

  // R16: a key, badge or row that switched a layer (`pressLayer`) asked the store for a flash; the viewport is here, so this is where it is carried out.
  const handledFlash = useRef(store.getState().flashRequest);
  useEffect(
    () =>
      store.subscribe((state) => {
        const request = state.flashRequest;
        if (request === null || request === handledFlash.current) return;
        handledFlash.current = request;
        if (latest.current.blocked) return;
        const material = session.layerCoverageMaterial(request.layer);
        if (material.ok) viewport.flashMaterial(material.value).catch(() => undefined);
      }),
    [store, session, viewport],
  );

  // R28: a rebuild or a bake ends with the engine's own flags; the store's are the ones the user sees, so push them again.
  const previousPhase = useRef(phase);
  useEffect(() => {
    const was = previousPhase.current;
    previousPhase.current = phase;
    if (phase !== 'ready' || (was !== 'rebuilding' && was !== 'baking')) return;
    const flags = store.getState().activeLayers;
    for (let layer = 0; layer < LAYER_COUNT; layer += 1) {
      if (session.getSnapshot().enabledLayers[layer] === false) continue; // custom R22: the session refuses a layer without an image
      const result = session.setLayerActive(layer, flags[layer] === true);
      if (!result.ok) {
        latest.current.onError(result.error);
        return;
      }
    }
  }, [phase, store, session]);

  // The toolbar reports the click on Exit or Bake and the moment the app has settled it; input stays blocked in between.
  const changeBusy = (busy: boolean): void => {
    if (busy) latest.current.blocked = true; // before the next render, so a key in between does nothing
    setPending((count) => Math.max(0, count + (busy ? 1 : -1)));
  };

  return (
    <>
      <ProjectionToolbar
        session={session}
        store={store}
        bakeSizePx={bakeSizePx}
        closeOpenStroke={pointer.closeOpenStroke}
        onEdited={onEdited}
        onExit={onExit}
        onBake={onBake}
        {...(hiddenTexelsFor === undefined ? {} : { hiddenTexelsFor })}
        {...(confirmBake === undefined ? {} : { confirmBake })}
        {...(prepareBake === undefined ? {} : { prepareBake })}
        {...(waitForPaint === undefined ? {} : { waitForPaint })}
        onError={onError}
        onBusyChange={changeBusy}
        locked={inputLocked}
      />
      <LayerBadges session={session} store={store} handle={handle} viewDirections={viewDirections} names={layers.map((layer) => layer.name)} disabled={blocked} />
      <BrushCursor handle={handle} store={store} strokeRadiusWorld={pointer.strokeRadiusWorld} clock={clock} />
    </>
  );
}
