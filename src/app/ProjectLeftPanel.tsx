import type { ReactNode } from 'react';
import { checkUvOverlap, loadModel } from '../projection/engine';
import { ProjectionsTab } from '../projection/mode';
import type { ProjectStore } from '../projects/ProjectStore';
import type { ProjectRecord } from '../projects/records/projectRecords';
import type { ModelTextureRecord } from '../viewport';
import type { SetLayerViews } from './host/describeSetLayers';
import { SavedSetsList } from './host/SavedSetsList';
import type { ProjectionHost } from './host/useProjectionHost';
import { LeftPanel } from './LeftPanel';
import { TexturesTab } from './textures/TexturesTab';
import type { useShellPanels } from './useShellPanels';
import { useUvLayout } from './uv/useUvLayout';
import { UvTab } from './uv/UvTab';

interface ProjectLeftPanelProps {
  store: ProjectStore;
  projectId: string;
  shell: ReturnType<typeof useShellPanels>;
  textures: ModelTextureRecord[] | null;
  uvProject: Pick<ProjectRecord, 'id' | 'modelBlobKey'> | null; // the project while its model is shown
  host: ProjectionHost;
  layerViews: SetLayerViews | null; // the open set's layers; null while no set is open
}

// The left column of an open project: Textures, UV, and Projections (the saved sets, or the open set's layers).
export function ProjectLeftPanel({ store, projectId, shell, textures, uvProject, host, layerViews }: ProjectLeftPanelProps): React.JSX.Element {
  const uvLayout = useUvLayout({ active: shell.leftTab === 'uv', store, project: uvProject, loadModel, checkUvOverlap });
  const projections: ReactNode =
    host.open === null || layerViews === null ? (
      <SavedSetsList rows={host.rows} disabledReason={host.disabledReason} enterError={host.enterError?.message ?? null} onEnter={(setId) => void host.enter(setId)} />
    ) : (
      <ProjectionsTab session={host.open.session} layers={layerViews.layers} auxCount={layerViews.auxCount} />
    );
  return (
    <LeftPanel
      tab={shell.leftTab}
      onTabChange={shell.setLeftTab}
      content={{
        textures: <TexturesTab key={projectId} textures={textures} openIndex={shell.textureOverlay} onOpen={shell.openTexture} onClose={shell.closeTexture} />,
        uv: <UvTab key={projectId} state={uvLayout} zoom={shell.uvZoom} onZoomChange={shell.setUvZoom} overlay={shell.uvOverlay} onOverlayChange={shell.setUvOverlay} coverageAvailable={false} />,
        projections,
      }}
    />
  );
}
