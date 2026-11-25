import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { PixelPicture, UvMesh } from '../../generation/normal/uprightTypes';
import { readUvMesh, type LoadedModel } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { ProjectRecord } from '../../projects/records/projectRecords';
import type { Viewport } from '../../viewport';
import { buildEnterContext, type EnterScene } from './buildEnterContext';
import { createNormalViewportPort } from './createNormalViewportPort';
import { decideRowEnter } from './decideRowEnter';
import { listNormalRows, type NormalRow } from './listNormalRows';
import { createNormalReauthorSession, type NormalReauthorSession } from './NormalReauthorSession';
import { decodeNormalPng, decodeStoredBitmap, encodeNormalPng, makeNormalBitmap } from './normalBrowserCodec';
import type { ReauthorState } from './reauthorTypes';
import type { ReauthorWorkerLike } from './ReauthorJobRunner';

interface Options {
  store: Pick<ProjectStore, 'readBlob' | 'saveNormalEdit'>;
  projectId: string;
  viewport: Pick<Viewport, 'replacePictureBitmap'> | null;
  project: Pick<ProjectRecord, 'pictures' | 'slots' | 'normalRecipes' | 'mesh'> | null; // the project while its model is shown
  engineModel: LoadedModel | null;
  canWrite: boolean;
  projectionOpen: boolean;
  taskRunning: boolean;
  onSaved: () => void; // an edit was stored: the project's record is read again
}

export interface NormalRowView extends NormalRow {
  disabledReason: string | null; // R2; null when Enter works
}

export interface NormalReauthorView {
  rows: readonly NormalRowView[];
  state: ReauthorState;
  preview: PixelPicture | null; // R3: what the panel's preview shows
  panelOpen: boolean;
  openPictureId: string | null;
  sharpenable: boolean; // the open picture has a stored height, so Sharpness works (normal-height-edit R13)
  message: string | null; // the last refusal or failure the panel reported (R15)
  enter: (pictureId: string) => void;
  session: NormalReauthorSession;
}

const createReauthorWorker = (): ReauthorWorkerLike => new Worker(new URL('../../generation/normal/reauthor/reauthorWorker.ts', import.meta.url), { type: 'module' }) as unknown as ReauthorWorkerLike;

/** normal-reauthor R1-R3, R13-R15: the rows of the Projections tab and the one panel session of the open project, wired to the store, the engine model and the viewport. */
export function useNormalReauthor(options: Options): NormalReauthorView {
  const { projectId, project, projectionOpen } = options;
  const latest = useRef(options);
  latest.current = options;
  const [panelOpen, setPanelOpen] = useState(false);
  const [openPictureId, setOpenPictureId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const panelOpenRef = useRef(false);
  const sessionRef = useRef<NormalReauthorSession | null>(null);

  const session = useMemo(() => {
    const sceneOf = (): EnterScene => {
      const now = latest.current;
      return { modelLoaded: now.engineModel !== null && now.project !== null, canWrite: now.canWrite, projectionOpen: now.projectionOpen, panelOpen: panelOpenRef.current, taskRunning: now.taskRunning, uvSource: now.project?.mesh.uvSource ?? 'none', pictures: now.project?.pictures ?? [], recipes: now.project?.normalRecipes ?? [] };
    };
    const readStored = (pictureId: string): Promise<ImageBitmap | null> => {
      const picture = latest.current.project?.pictures.find((candidate) => candidate.id === pictureId);
      return picture === undefined ? Promise.resolve(null) : latest.current.store.readBlob(projectId, picture.blobKey).then(decodeStoredBitmap);
    };
    const noViewport = { replacePictureBitmap: (): boolean => false };
    const shown = createNormalViewportPort({
      viewport: { replacePictureBitmap: (pictureId, bitmap) => (latest.current.viewport ?? noViewport).replacePictureBitmap(pictureId, bitmap) },
      makeBitmap: makeNormalBitmap,
      readStoredBitmap: readStored,
    });
    const created = createNormalReauthorSession({
      enterContext: (pictureId) => buildEnterContext(sceneOf(), pictureId),
      readPicture: (pictureId) => {
        const now = latest.current.project;
        const picture = now?.pictures.find((candidate) => candidate.id === pictureId);
        return picture === undefined ? undefined : { picture, recipe: now?.normalRecipes?.find((candidate) => candidate.pictureId === pictureId) };
      },
      getMesh: (): UvMesh | null => (latest.current.engineModel === null ? null : readUvMesh(latest.current.engineModel)),
      store: {
        readBlob: (key) => latest.current.store.readBlob(projectId, key),
        saveNormalEdit: async (input) => {
          const stored = await latest.current.store.saveNormalEdit(projectId, input);
          if (stored.ok) latest.current.onSaved();
          return stored;
        },
      },
      codec: { decodePng: decodeNormalPng, encodePng: encodeNormalPng },
      viewport: shown,
      createWorker: createReauthorWorker,
      notify: setMessage,
      setPanelOpen: (open) => {
        panelOpenRef.current = open;
        setPanelOpen(open);
        if (!open) setOpenPictureId(null);
      },
    });
    sessionRef.current = created;
    return created;
  }, [projectId]);

  const state = useSyncExternalStore(session.subscribe, session.getState);

  useEffect(() => () => void session.close(), [session]); // closing the project closes the panel and saves (R14)

  const modelLoaded = options.engineModel !== null;
  useEffect(() => {
    if (!modelLoaded) session.discard('unloaded'); // R14: the model is gone
  }, [modelLoaded, session]);

  const pictures = project?.pictures;
  useEffect(() => {
    if (openPictureId !== null && pictures !== undefined && !pictures.some((picture) => picture.id === openPictureId)) session.discard('deleted'); // R14, R17
  }, [pictures, openPictureId, session]);

  const enter = useCallback(
    (pictureId: string): void => {
      setMessage(null);
      setOpenPictureId(pictureId);
      void session.open(pictureId).then(() => {
        if (session.getState().phase === 'closed') setOpenPictureId(null); // refused, or the file could not be loaded
      });
    },
    [session],
  );

  const scene: EnterScene = {
    modelLoaded: options.engineModel !== null && project !== null,
    canWrite: options.canWrite,
    projectionOpen,
    panelOpen,
    taskRunning: options.taskRunning,
    uvSource: project?.mesh.uvSource ?? 'none',
    pictures: project?.pictures ?? [],
    recipes: project?.normalRecipes ?? [],
  };
  const rows = listNormalRows(project?.pictures ?? [], project?.slots ?? []).map((row): NormalRowView => {
    const decision = decideRowEnter(buildEnterContext(scene, row.pictureId));
    return { ...row, disabledReason: decision.enabled ? null : decision.reason };
  });

  const sharpenable = project?.normalRecipes?.find((recipe) => recipe.pictureId === openPictureId)?.baseKind === 'height'; // normal-height-edit R13

  return { rows, state, preview: session.getPreview(), panelOpen, openPictureId, sharpenable, message, enter, session };
}
