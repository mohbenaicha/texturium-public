import { useEffect, useRef } from 'react';
import type { StoreApi } from 'zustand';
import type { GenerateState } from '../../generation';
import type { LoadedModel } from '../../projection/engine';
import type { ProjectRecord } from '../../projects/records/projectRecords';
import type { ModelMaterialRecord, ModelTextureRecord } from '../../viewport';
import { albedoSceneKey, describeAlbedoInForce } from '../generate/describeAlbedoInForce';
import type { ProjectionHost } from './useProjectionHost';

export interface GenerateSceneOptions {
  projectId: string;
  panel: StoreApi<GenerateState>;
  project: ProjectRecord | null;
  engineModel: LoadedModel | null;
  host: Pick<ProjectionHost, 'open' | 'busy'>;
  canWrite: boolean;
  normalPanelOpen?: boolean;
  textures?: readonly ModelTextureRecord[] | null;
  materials?: readonly ModelMaterialRecord[] | null;
}

/** Generate R18, R20, R41: tells the panel what the open project's scene allows, and drops the enhancer snapshot of an earlier project. */
export function useGenerateSceneSync(options: GenerateSceneOptions): void {
  const { projectId, panel, project, engineModel, host, canWrite, materials } = options;
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    panel.getState().setEnhancerSnapshot(null); // R41: a snapshot belongs to the project it was made in
  }, [projectId, panel]);

  const uvSource = project?.mesh.uvSource ?? 'none';
  const hasProject = project !== null;
  const hasEngineModel = engineModel !== null;
  const setOpen = host.open !== null;
  const setBusy = host.busy;
  const normalPanelOpen = options.normalPanelOpen ?? false;
  // normal-map R2: the albedo picture in force on every material, known once the project and the material list are
  const albedoScene = project !== null && materials != null ? describeAlbedoInForce(project, materials, options.textures ?? []) : null;
  const albedoKey = albedoScene === null ? '' : albedoSceneKey(albedoScene);
  useEffect(() => {
    const scene = latest.current;
    const known = scene.project !== null && scene.materials != null ? describeAlbedoInForce(scene.project, scene.materials, scene.textures ?? []) : null;
    panel.getState().setSceneState({
      hasModel: hasProject && hasEngineModel,
      hasUvs: uvSource !== 'none',
      readOnly: !canWrite,
      setOpen,
      setBusy,
      normalPanelOpen,
      ...(known === null ? {} : { albedoInForce: known.inForce, sourceIsSquare: known.square }),
    });
  }, [panel, hasProject, hasEngineModel, uvSource, canWrite, setOpen, setBusy, normalPanelOpen, albedoKey]);
}
