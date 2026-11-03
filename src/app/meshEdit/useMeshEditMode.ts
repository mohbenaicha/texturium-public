import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { applyMeshEdits } from '../../meshEdit/apply/applyMeshEdits';
import { restoreOriginalModel } from '../../meshEdit/apply/restoreOriginalModel';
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
}

/** The state behind the Edit mesh button, the mode and its Apply / Restore (spec mesh/edit R1, R4, R24-R27). */
export function useMeshEditMode({ store, projectId, viewport, project, modelLoading, canWrite, busy, reloadModel }: MeshEditModeOptions): MeshEditMode {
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
  const refusal = useMemo(() => (asset === undefined ? null : checkEditable(asset)), [asset]); // a new model is a new asset
  const entryBlock = describeEntryBlock({ modelShown: project !== null && !modelLoading && asset !== undefined, canWrite, busy, refusal, lostExtension });

  const close = useCallback((): void => {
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
    if (started.ok) setRunning(started.value);
  }, [viewport, entryBlock]);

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

  const apply = useCallback(async (): Promise<boolean> => {
    const session = latestRunning.current?.session;
    if (!session || working) return false;
    setWorking(true);
    meshEditStore.getState().setLocked(true);
    try {
      const result = await applyMeshEdits(projectId, { store, engine: { loadModel }, loadModelAsset, exportScene: exportSceneGlb, session, newId: () => crypto.randomUUID() });
      if (!result.ok) {
        meshEditStore.getState().setNotice({ kind: 'error', text: result.error.message });
        return false;
      }
      return await finish(result.value.changed);
    } finally {
      meshEditStore.getState().setLocked(false);
      setWorking(false);
    }
  }, [projectId, store, working, finish]);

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
    if (latestRunning.current === null) return true;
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
    return apply();
  }, [close, apply]);

  // R4: a reload or a closed tab with unapplied edits shows the browser's own prompt.
  useEffect(() => {
    if (running === null || !hasChanges) return undefined;
    const warn = (event: BeforeUnloadEvent): void => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [running, hasChanges]);

  return { running, entryBlock, working, canRestore: project?.originalModelBlobKey !== undefined, enter, close, apply, restore, leavePrompt, answerLeave, requestLeave };
}
