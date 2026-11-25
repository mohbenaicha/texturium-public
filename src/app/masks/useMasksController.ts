import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { readUvMesh, type LoadedModel } from '../../projection/engine';
import type { ProjectStore, PictureTarget } from '../../projects/ProjectStore';
import type { ProjectRecord } from '../../projects/records/projectRecords';
import type { Viewport } from '../../viewport';
import { findSourceAlbedo, toPictureTargets } from '../generate/findSourceAlbedo';
import { makeMapBitmap } from './greyPng';
import { createMasksController, type MasksController, type MasksControllerState } from './MasksController';
import { createMasksPorts } from './createMasksPorts';
import { DEFAULT_APP_SETTINGS } from '../../projects/records/appSettingsRecord';
import type { OwnedMaps } from './ownedPictureWriter';

interface Options {
  store: ProjectStore;
  projectId: string;
  viewport: Viewport | null;
  project: ProjectRecord | null; // the shown project; null while none is shown
  materials: readonly { index: number; name: string }[] | null;
  engineModel?: LoadedModel | null; // the shown model, for the island coverage of the gutter dilation (mask-mode R28)
}

export interface MasksUi {
  controller: MasksController;
  state: MasksControllerState | null;
  overlayOn: boolean;
  setOverlayOn(on: boolean): void;
  opacity: number;
  setOpacity(opacity: number): void;
  setHighlight(label: number | null): void;
}

const SAVE_OPACITY_AFTER_MS = 400;
const NO_MATERIALS: readonly PictureTarget[] = [];

/** The palette as the overlay indexes it: entry k is label k. */
function paletteByLabel(state: MasksControllerState): { hex: string }[] {
  const palette: { hex: string }[] = [];
  for (const entry of state.record.core.palette) palette[entry.label] = { hex: entry.hex };
  for (let label = 0; label < palette.length; label += 1) palette[label] ??= { hex: '#000000' };
  return palette;
}

/**
 * Mask-mode R13, R14, R18-R20: the project's masks controller for the open project: loads the record once, tells it which albedo is in force, shows its finished maps on
 * the model, and keeps the viewport's overlay in step with the overlay switch, the opacity (an app preference) and the swatch under the pointer.
 */
export function useMasksController({ store, projectId, viewport, project, materials, engineModel = null }: Options): MasksUi {
  const modelRef = useRef(engineModel);
  modelRef.current = engineModel;
  const targets = useMemo(() => (materials === null ? NO_MATERIALS : toPictureTargets(materials)), [materials]);
  const targetsRef = useRef(targets);
  targetsRef.current = targets;
  const projectRef = useRef(project);
  projectRef.current = project;

  const controller = useMemo(() => createMasksController(createMasksPorts({ store, projectId, materials: () => targetsRef.current, readMesh: () => (modelRef.current === null ? null : readUvMesh(modelRef.current)) })), [store, projectId]);
  useEffect(() => () => controller.dispose(), [controller]);
  const state = useSyncExternalStore(controller.subscribe, controller.state);

  const loadedFor = useRef<MasksController | null>(null);
  const shown = project !== null;
  const stored = project?.masks;
  useEffect(() => {
    if (!shown || loadedFor.current === controller) return;
    loadedFor.current = controller; // after this the controller is the one that changes the record
    void controller.load(stored);
  }, [controller, shown, stored]);

  // Mask-mode R26: the store removes the record when the UVs change (Generate UV, a replaced model); the controller must not keep merging into labels of the old layout.
  const lastStored = useRef(stored);
  useEffect(() => {
    const before = lastStored.current;
    lastStored.current = stored;
    if (shown && before !== undefined && stored === undefined && loadedFor.current === controller) void controller.load(undefined);
  }, [controller, shown, stored]);

  const albedoId = project === null ? null : (findSourceAlbedo(project, targets)?.id ?? null);
  const sourceAvailable = project === null || state === null ? true : project.pictures.some((picture) => picture.id === state.record.albedoPictureId);
  useEffect(() => controller.setAlbedo({ inForce: albedoId, sourceAvailable }), [controller, albedoId, sourceAvailable]);

  useEffect(() => {
    if (viewport === null) return undefined;
    let counter = 0;
    return controller.onMaps((maps: OwnedMaps) => {
      const current = controller.state();
      const slots = projectRef.current?.slots ?? [];
      if (current === null) return;
      void (async () => {
        for (const channel of ['rough', 'metal'] as const) {
          const id = channel === 'rough' ? current.record.roughPictureId : current.record.metalPictureId;
          const mine = id === null ? [] : slots.filter((slot) => slot.channel === channel && slot.pictureId === id);
          if (id === null || mine.length === 0) continue;
          counter += 1;
          const bitmap = await makeMapBitmap(maps[channel]);
          for (const slot of mine) viewport.setMaterialPicture(slot.materialIndex, channel, { id: `${id}:live${counter}`, bitmap });
        }
      })();
    });
  }, [controller, viewport]);

  const [overlayOn, setOverlayOn] = useState(false); // off at start, this session only (R18)
  const [highlight, setHighlight] = useState<number | null>(null);
  const [opacity, setOpacityValue] = useState(DEFAULT_APP_SETTINGS.maskOverlayOpacity);
  useEffect(() => {
    let cancelled = false;
    void store
      .loadAppSettings()
      .then((settings) => {
        if (!cancelled) setOpacityValue(settings.maskOverlayOpacity);
      })
      .catch(() => undefined); // unreadable settings keep the default
    return () => {
      cancelled = true;
    };
  }, [store]);
  const pendingOpacity = useRef<number | null>(null);
  const setOpacity = useCallback(
    (next: number) => {
      setOpacityValue(next);
      pendingOpacity.current = next;
    },
    [],
  );
  useEffect(() => {
    if (pendingOpacity.current === null) return undefined;
    const value = pendingOpacity.current;
    const timer = setTimeout(() => {
      pendingOpacity.current = null;
      void store.saveAppSettings({ maskOverlayOpacity: value });
    }, SAVE_OPACITY_AFTER_MS);
    return () => clearTimeout(timer);
  }, [store, opacity]);

  useEffect(() => {
    if (viewport === null) return undefined;
    viewport.setMaskOverlay(state === null ? null : { labels: state.labels, size: state.record.size, palette: paletteByLabel(state), on: overlayOn, opacity, highlight });
    return undefined;
  }, [viewport, state?.labels, state?.record.size, state?.record.core.palette, overlayOn, opacity, highlight]);
  useEffect(() => () => viewport?.setMaskOverlay(null), [viewport]);

  return { controller, state, overlayOn, setOverlayOn, opacity, setOpacity, setHighlight };
}
