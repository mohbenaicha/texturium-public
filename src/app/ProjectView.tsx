import { useEffect, useState } from 'react';
import type { ProjectStore } from '../projects/ProjectStore';
import { ViewportCanvas, ViewportCorner, ViewportSettingsPanel, type Viewport } from '../viewport';
import { AppShell } from './AppShell';
import { LeftPanel } from './LeftPanel';
import { forgetOpenProject, rememberOpenProject } from './openProjectMemory';
import { RightPanel } from './RightPanel';
import { listHash } from './router';
import { useShellStore } from './shellStore';
import { StatusBar } from './StatusBar';
import { TopBar } from './TopBar';
import { useViewportSettings } from './useViewportSettings';
import './ProjectView.css';

const EMPTY_TAB = <p className="project-view__empty">Nothing to show yet.</p>;

// An open project: the shell around the viewport. No model is loaded here yet (projects P8).
export function ProjectView({ store, projectId }: { store: ProjectStore; projectId: string }): React.JSX.Element {
  const leftTab = useShellStore((state) => state.leftTab);
  const setLeftTab = useShellStore((state) => state.setLeftTab);
  const shadingMode = useShellStore((state) => state.shadingMode);
  const setShadingMode = useShellStore((state) => state.setShadingMode);
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { settings, change } = useViewportSettings(store, viewport);

  useEffect(() => {
    void rememberOpenProject(store, projectId);
  }, [store, projectId]);

  useEffect(() => {
    viewport?.setShadingMode(shadingMode);
  }, [viewport, shadingMode]);

  const openProjectList = async (): Promise<void> => {
    await forgetOpenProject(store);
    window.location.hash = listHash();
  };

  return (
    <AppShell
      topBar={<TopBar shadingMode={shadingMode} onShadingModeChange={setShadingMode} onResetView={() => viewport?.resetView()} onOpenProject={() => void openProjectList()} />}
      left={<LeftPanel tab={leftTab} onTabChange={setLeftTab} content={{ textures: EMPTY_TAB, uv: EMPTY_TAB, projections: EMPTY_TAB }} />}
      viewport={
        <ViewportCanvas
          onReady={setViewport}
          overlay={(ready) => (
            <ViewportCorner
              viewport={ready}
              settingsOpen={settingsOpen}
              onSettingsOpenChange={setSettingsOpen}
              settingsPanel={<ViewportSettingsPanel settings={settings} onChange={change} />}
            />
          )}
        />
      }
      right={<RightPanel>{null}</RightPanel>}
      status={<StatusBar triangleCount={null} vertexCount={null} uvStatus="none" debugLabel={null} />}
    />
  );
}
