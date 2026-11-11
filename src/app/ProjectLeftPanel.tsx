import type { ReactNode } from 'react';
import { checkUvOverlap, loadModel } from '../projection/engine';
import { ProjectionsTab } from '../projection/mode';
import type { ProjectStore } from '../projects/ProjectStore';
import type { ProjectRecord } from '../projects/records/projectRecords';
import type { ModelMaterialRecord, ModelTextureRecord } from '../viewport';
import type { SetLayerViews } from './host/describeSetLayers';
import { SavedSetsList } from './host/SavedSetsList';
import type { ProjectionHost } from './host/useProjectionHost';
import { LeftPanel } from '../shell';
import { LEFT_TAB_OPTIONS } from './leftTabs';
import { TexturesTab } from './textures/TexturesTab';
import type { useShellPanels } from './useShellPanels';
import { useUvLayout } from './uv/useUvLayout';
import { UvTabFromShell } from './uv/UvTabFromShell';

interface ProjectLeftPanelProps {
  store: ProjectStore;
  projectId: string;
  shell: ReturnType<typeof useShellPanels>;
  projectName: string;
  pictureProject: Pick<ProjectRecord, 'pictures' | 'slots'> | null; // the project's pictures and slots while its model is shown
  textures: ModelTextureRecord[] | null; // the model file's own pictures
  materials: ModelMaterialRecord[] | null;
  unreadable: ReadonlySet<string>; // generated pictures the model could not show
  pictureLockReason: string | null; // why pictures cannot be changed now (textures R18)
  refreshPictures: () => Promise<void>;
  uvProject: Pick<ProjectRecord, 'id' | 'modelBlobKey'> | null; // the project while its model is shown
  host: ProjectionHost;
  layerViews: SetLayerViews | null; // the open set's layers; null while no set is open
}

// The left column of an open project: Materials, UV, and Projections (the saved sets, or the open set's layers).
export function ProjectLeftPanel({ store, projectId, shell, projectName, pictureProject, textures, materials, unreadable, pictureLockReason, refreshPictures, uvProject, host, layerViews }: ProjectLeftPanelProps): React.JSX.Element {
  const uvLayout = useUvLayout({ active: shell.leftTab === 'uv', store, project: uvProject, loadModel, checkUvOverlap });
  const projections: ReactNode =
    host.open === null || layerViews === null ? (
      <SavedSetsList rows={host.rows} disabledReason={host.disabledReason} enterError={host.enterError?.message ?? null} onEnter={(setId) => void host.enter(setId)} onDelete={host.removeSet} />
    ) : (
      <ProjectionsTab session={host.open.session} layers={layerViews.layers} auxCount={layerViews.auxCount} />
    );
  return (
    <LeftPanel
      label="Left panel"
      tabs={LEFT_TAB_OPTIONS}
      tab={shell.leftTab}
      onTabChange={shell.setLeftTab}
      content={{
        textures: (
          <TexturesTab
            key={projectId}
            store={store}
            projectId={projectId}
            projectName={projectName}
            project={pictureProject}
            originals={textures}
            materials={materials}
            unreadable={unreadable}
            lockReason={pictureLockReason}
            refresh={refreshPictures}
            shadingMode={shell.shadingMode}
            onShadingModeChange={shell.setShadingMode}
          />
        ),
        uv: <UvTabFromShell key={projectId} state={uvLayout} coverageAvailable={false} />,
        projections,
      }}
    />
  );
}
