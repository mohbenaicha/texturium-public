import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { beginApply, type EditedModelJob } from '../../meshEdit/apply/applyMeshEdits';
import { restoreOriginalModel } from '../../meshEdit/apply/restoreOriginalModel';
import { saveAppliedEdits, type SaveChoice } from '../../meshEdit/apply/saveAppliedEdits';
import { meshEditSaveStore } from '../../meshEdit/apply/saveState';
import { describeEntryBlock } from '../../meshEdit/entryBlock';
import { meshEditStore } from '../../meshEdit/meshEditStore';
import { startMeshEdit, type RunningMeshEdit } from '../../meshEdit/view/startMeshEdit';
import { checkEditable } from '../../meshEdit/view/sessionState';
import { loadModel } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { ProjectRecord } from '../../projects/records/projectRecords';
import type { Viewport } from '../../viewport';
import { exportSceneGlb, extensionsLostOnExport } from '../../viewport/exportSceneGlb';
import { loadModelAsset } from '../../viewport/loadModelAsset';
import { startPreparingApply, type ApplyPreparation } from '../../meshEdit/apply/preparedApply';
import { showAppliedEdits } from './showAppliedEdits';

type LeaveChoice = 'apply' | 'discard' | 'stay';

interface MeshEditModeOptions {
  store: ProjectStore;
  projectId: string;
  viewport: Viewport | null;
  project: ProjectRecord | null; // the shown project; null while there is no model
  modelLoading: boolean;
  canWrite: boolean;
  busy: boolean; // a projection set is open, or Generate, Generate UV or a bake is running
  reloadModel: () => Promise<string | null>;
  adoptProject: (project: ProjectRecord) => void; // Apply changed the shown model in place: the project record to take over
}

export interface MeshEditMode {
  running: RunningMeshEdit | null;
  entryBlock: string | null; // why Edit mesh is off (R1), or null
  working: boolean; // Apply or Restore original is running
  canRestore: boolean; // R26
  enter(): void;
  close(): void; // drops every unapplied edit (R4, R5)
  apply(): Promise<boolean>; // R24-R26; true when the mode closed
  restore(): Promise<boolean>; // R26
  leavePrompt: boolean; // the route guard is asking Apply / Discard / Stay (R4)
  answerLeave(choice: LeaveChoice): void;
  requestLeave(): Promise<boolean>; // for the route guard: true when the move may go on
  saveFailure: string | null; // R33: why storing the applied edits failed, while the person has to choose
  answerSave(choice: 'retry' | 'discard'): void; // R33
}

/** The state behind the Edit mesh button, the mode and its Apply / Restore (spec mesh/edit R1, R4, R24-R27). */
export function useMeshEditMode({ store, projectId, viewport, project, modelLoading, canWrite, busy, reloadModel, adoptProject }: MeshEditModeOptions): MeshEditMode {
  const [running, setRunning] = useState<RunningMeshEdit | null>(null);
  const [working, setWorking] = useState(false);
  const [lostExtension, setLostExtension] = useState<string | null>(null);
  const [leavePrompt, setLeavePrompt] = useState(false);
  const leaveAnswer = useRef<((choice: LeaveChoice) => void) | null>(null);
  const hasChanges = useStore(meshEditStore, (state) => state.hasChanges);
  const latestRunning = useRef(running);
  latestRunning.current = running;

  const modelBlobKey = project?.modelBlobKey ?? null;
  useEffect(() => {
    setLostExtension(null);
    if (modelBlobKey === null) return undefined;
    let cancelled = false;
    void (async () => {
      const blob = await store.readBlob(projectId, modelBlobKey);
      const bytes = blob === null ? null : await blob.arrayBuffer().catch(() => null);
      if (!cancelled && bytes !== null) setLostExtension(extensionsLostOnExport(bytes)[0] ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [store, projectId, modelBlobKey]);

  const asset = viewport?.modelAsset();
  const refusal = useMemo(() => (asset === undefined ? null : checkEditable(asset)), [asset, modelBlobKey]); // a new model is a new asset; an applied edit changes the shown one in place
  const entryBlock = describeEntryBlock({ modelShown: project !== null && !modelLoading && asset !== undefined, canWrite, busy, refusal, lostExtension });

  const preparation = useRef<ApplyPreparation | null>(null); // R25: Apply's reading and decoding, done while the mode is open
  const close = useCallback((): void => {
    preparation.current?.discard();
    preparation.current = null;
    latestRunning.current?.dispose();
    latestRunning.current = null;
    setRunning(null);
  }, []);
  useEffect(() => close, [close, projectId]); // leaving the project drops the session; the route guard has asked first

  const enter = useCallback((): void => {
    if (viewport === null || entryBlock !== null || latestRunning.current !== null) return;
    const current = viewport.modelAsset();
    if (current === undefined) return;
    const started = startMeshEdit(viewport, current, meshEditStore);
    if (!started.ok) return;
    preparation.current = startPreparingApply(projectId, { store, loadModelAsset });
    setRunning(started.value);
  }, [viewport, entryBlock, projectId, store]);

  const finish = useCallback(
    async (changed: boolean): Promise<boolean> => {
      close();
      if (!changed) return true;
      const problem = await reloadModel();
      if (problem !== null) meshEditStore.getState().setNotice({ kind: 'error', text: problem });
      return true;
    },
    [close, reloadModel],
  );

  const pendingSave = useRef<Promise<boolean> | null>(null);
  const liveProjectId = useRef(projectId);
  liveProjectId.current = projectId;
  const saveChoice = useRef<((choice: SaveChoice) => void) | null>(null);
  const answerSave = useCallback((choice: SaveChoice): void => {
    saveChoice.current?.(choice);
    saveChoice.current = null;
  }, []);
  useEffect(() => () => answerSave('abandon'), [answerSave, projectId]); // nobody is left to choose once the project is left

  /** R33: stores the edits already on screen; resolves true once the file is stored. */
  const saveInBackground = useCallback(
    (job: EditedModelJob, swapped: boolean): Promise<boolean> => {
      const savedFor = projectId;
      const stillHere = (): boolean => liveProjectId.current === savedFor;
      const showStored = async (): Promise<void> => {
        const problem = await reloadModel();
        if (problem !== null) meshEditStore.getState().setNotice({ kind: 'error', text: problem });
      };
      meshEditSaveStore.getState().begin();
      const saving = saveAppliedEdits({
        projectId,
        deps: { store, exportScene: exportSceneGlb, newId: () => crypto.randomUUID() },
        job,
        state: meshEditSaveStore.getState(),
        askChoice: () => new Promise<SaveChoice>((resolve) => (saveChoice.current = resolve)),
        onStored: async (stored) => {
          if (!stillHere()) return;
          if (swapped) adoptProject(stored);
          else await showStored(); // the viewport could not take the edits over: load the file now that it is stored
        },
        onDiscarded: async () => {
          if (stillHere()) await showStored();
        },
      });
      pendingSave.current = saving;
      void saving.finally(() => {
        if (pendingSave.current === saving) pendingSave.current = null;
      });
      return saving;
    },
    [projectId, store, reloadModel, adoptProject],
  );

  /** R24-R26, R33: closes the mode with the edits shown and starts storing them. `saved` is null when nothing needed storing. */
  const runApply = useCallback(async (): Promise<{ closed: boolean; saved: Promise<boolean> | null }> => {
    const session = latestRunning.current?.session;
    if (!session || working) return { closed: false, saved: null };
    setWorking(true);
    meshEditStore.getState().setLocked(true);
    try {
      const deps = { store, loadModelAsset, session };
      const begun = await beginApply(projectId, deps, (await preparation.current?.take()) ?? null);
      if (!begun.ok) {
        meshEditStore.getState().setNotice({ kind: 'error', text: begun.error.message });
        return { closed: false, saved: null };
      }
      if (begun.value.kind === 'unchanged') {
        close();
        return { closed: true, saved: null };
      }
      const swapped = viewport !== null && showAppliedEdits({ session, closeMode: close, viewport });
      if (viewport === null) close();
      return { closed: true, saved: saveInBackground(begun.value.job, swapped) };
    } finally {
      meshEditStore.getState().setLocked(false);
      setWorking(false);
    }
  }, [projectId, store, working, close, viewport, saveInBackground]);

  const apply = useCallback(async (): Promise<boolean> => (await runApply()).closed, [runApply]);

  const restore = useCallback(async (): Promise<boolean> => {
    if (!latestRunning.current || working) return false;
    setWorking(true);
    meshEditStore.getState().setLocked(true);
    try {
      const result = await restoreOriginalModel(projectId, { store, engine: { loadModel } });
      if (!result.ok) {
        meshEditStore.getState().setNotice({ kind: 'error', text: result.error.message });
        return false;
      }
      return await finish(true);
    } finally {
      meshEditStore.getState().setLocked(false);
      setWorking(false);
    }
  }, [projectId, store, working, finish]);

  const answerLeave = useCallback((choice: LeaveChoice): void => {
    setLeavePrompt(false);
    leaveAnswer.current?.(choice);
    leaveAnswer.current = null;
  }, []);

  const requestLeave = useCallback(async (): Promise<boolean> => {
    if (latestRunning.current === null) return pendingSave.current === null ? true : await pendingSave.current; // R33: the file is stored first
    if (!latestRunning.current.session.hasChanges()) {
      close();
      return true;
    }
    setLeavePrompt(true);
    const choice = await new Promise<LeaveChoice>((resolve) => {
      leaveAnswer.current = resolve;
    });
    if (choice === 'stay') return false;
    if (choice === 'discard') {
      close();
      return true;
    }
    const { closed, saved } = await runApply();
    return closed && (saved === null || (await saved)); // R33: stays when storing fails
  }, [close, runApply]);

  // R4: a reload or a closed tab with unapplied edits shows the browser's own prompt.
  useEffect(() => {
    if (running === null || !hasChanges) return undefined;
    const warn = (event: BeforeUnloadEvent): void => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [running, hasChanges]);

  const saveFailure = useStore(meshEditSaveStore, (state) => (state.phase === 'failed' ? state.message : null));
  return { running, entryBlock, working, canRestore: project?.originalModelBlobKey !== undefined, enter, close, apply, restore, leavePrompt, answerLeave, requestLeave, saveFailure, answerSave };
}
