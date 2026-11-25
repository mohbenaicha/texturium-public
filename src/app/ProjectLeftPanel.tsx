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
import { NormalPanel } from './normal/NormalPanel';
import { encodeNormalPng } from './normal/normalBrowserCodec';
import { NormalRowsList } from './normal/NormalRowsList';
import type { NormalReauthorView } from './normal/useNormalReauthor';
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
  normal: NormalReauthorView; // the generated normal maps' rows and panel (normal-reauthor R1-R3)
}

const NORMAL_PANEL_OPEN = 'Close the normal panel first.'; // normal-reauthor R3

// The left column of an open project: Materials, UV, and Projections (the saved sets, or the open set's layers).
export function ProjectLeftPanel({ store, projectId, shell, projectName, pictureProject, textures, materials, unreadable, pictureLockReason, refreshPictures, uvProject, host, layerViews, normal }: ProjectLeftPanelProps): React.JSX.Element {
  const uvLayout = useUvLayout({ active: shell.leftTab === 'uv', store, project: uvProject, loadModel, checkUvOverlap });
  const projections: ReactNode =
    host.open === null || layerViews === null ? (
      <>
        {normal.panelOpen && <NormalPanel state={normal.state} preview={normal.preview} encodePng={encodeNormalPng} />}
        <SavedSetsList rows={host.rows} disabledReason={normal.panelOpen ? NORMAL_PANEL_OPEN : host.disabledReason} enterError={host.enterError?.message ?? null} onEnter={(setId) => void host.enter(setId)} onDelete={host.removeSet} />
        {!normal.panelOpen && normal.message !== null && <p role="alert" className="saved-sets__error">{normal.message}</p>}
        <NormalRowsList rows={normal.rows} onEnter={normal.enter} />
      </>
    ) : (
      <ProjectionsTab session={host.open.session} layers={layerViews.layers} />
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
