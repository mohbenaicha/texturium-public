import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BoxGeometry, Mesh, MeshBasicMaterial } from 'three';
import { ViewportCanvas, ViewportCorner, type Viewport } from '../../src/viewport';

// A viewport with its corner controls and hint over one red cube, at a fixed offset and size so layout can be measured.
function Harness(): React.JSX.Element {
  const [settingsOpen, setSettingsOpen] = useState(false);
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
      overlay={(viewport) => <ViewportCorner viewport={viewport} settingsOpen={settingsOpen} onToggleSettings={() => setSettingsOpen((open) => !open)} />}
    />
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);
