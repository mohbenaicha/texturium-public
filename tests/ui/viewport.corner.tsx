import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BoxGeometry, Mesh, MeshBasicMaterial } from 'three';
import { DEFAULT_VIEWPORT_SETTINGS, ViewportCanvas, ViewportCorner, ViewportSettingsPanel, type Viewport, type ViewportSettings } from '../../src/viewport';

const patches: Partial<ViewportSettings>[] = [];
Object.assign(window, { cornerPatches: patches });

// A viewport with its corner controls and hint over one red cube, at a fixed offset and size so layout can be measured.
function Harness(): React.JSX.Element {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<ViewportSettings>(DEFAULT_VIEWPORT_SETTINGS);
  const change = (viewport: Viewport) => (patch: Partial<ViewportSettings>): void => {
    patches.push(patch);
    setSettings((current) => ({ ...current, ...patch }));
    viewport.setSettings(patch);
  };
  return (
    <ViewportCanvas
      onReady={(viewport: Viewport | null) => {
        if (viewport === null) return;
        viewport.scene.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0xff0000 })));
        viewport.invalidate();
        Object.assign(window, {
          cornerHarness: {
            projection: (): string => viewport.cameraRig.projection,
            distance: (): number => viewport.cameraRig.distance(),
            viewDirection: (): number[] => viewport.cameraRig.target.clone().sub(viewport.cameraRig.perspective.position).normalize().toArray(),
            position: (): number[] => viewport.cameraRig.perspective.position.toArray(),
            resetView: (): void => viewport.resetView(),
          },
        });
      }}
      overlay={(viewport) => (
        <ViewportCorner
          viewport={viewport}
          settingsOpen={settingsOpen}
          onSettingsOpenChange={setSettingsOpen}
          settingsPanel={<ViewportSettingsPanel settings={settings} onChange={change(viewport)} />}
          gridShown={settings.grid}
          onGridShownChange={(grid) => change(viewport)({ grid })}
        />
      )}
    />
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);
