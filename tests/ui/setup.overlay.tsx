// A page that shows the custom setup overlay over a stand-in viewport, with drawn snapshots, so its layout can be looked at without a model or a GPU.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/ui-kit';
import { KNOWN_MODELS } from '../../src/generation/catalog/knownModels';
import type { AtlasRender, CustomPlanRecord, NamedPlanRecord, SheetSettings } from '../../src/generation';
import { SetupOverlay } from '../../src/generation/ui/custom/SetupOverlay';
import type { RunMeasurements } from '../../src/app/generate/customTypes';
import { describeSheetPreviews } from '../../src/app/generate/setupPreview';
import { fitAuxGrid, fitSheet } from '../../src/projection/engine';

const SUNBURST: SheetSettings = { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' };
const NAMES = ['Front', 'Right', 'Back', 'Left', 'Top', 'Bottom'];
const planOf = (cameras: number[][]): CustomPlanRecord => ({ sheets: cameras.map((list) => ({ cameras: list, settings: SUNBURST })), aux: { settings: SUNBURST } });

// The silhouettes drawn below, as the trims the engine would measure; the layout is the engine's own fit.
const TRIMS = NAMES.map((_, index) => ({ x: (128 - (38 + index * 4)) / 256, y: 0.125, w: (2 * (38 + index * 4)) / 256, h: 0.75 }));
const CANVASES = [
  { width: 1024, height: 1024 },
  { width: 1536, height: 1024 },
  { width: 1024, height: 1536 },
];
const MEASURED = { selection: { selection: { auxCameraIds: Array.from({ length: 12 }, (_, index) => `aux-${index}`) } }, trims: TRIMS } as unknown as RunMeasurements;

async function drawSnapshot(index: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#303034';
  context.fillRect(0, 0, 256, 256);
  context.fillStyle = `hsl(${index * 55} 20% 80%)`;
  context.beginPath();
  context.ellipse(128, 128, 38 + index * 4, 96, 0, 0, Math.PI * 2);
  context.fill();
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob!), 'image/png'));
}

function Page(): React.JSX.Element {
  const [snapshots, setSnapshots] = useState<Blob[] | null>(null);
  const [render, setRender] = useState<AtlasRender>('grey');
  const [saved, setSaved] = useState<NamedPlanRecord[]>([{ name: 'Orc head', plan: planOf([[0, 1], [2, 3]]) }]);
  const count = Number(new URLSearchParams(window.location.search).get('images') ?? '4');
  const cameras = [[0], [2], [1, 3], [4, 5], [], []].slice(0, count);
  const own = Number(new URLSearchParams(window.location.search).get('cameras') ?? '0'); // ?cameras=N opens on the Custom tab with N cameras
  const camera = { azimuthDeg: 45, elevationDeg: 0, halfInRadii: 1, rightInRadii: 0, upInRadii: 0 };
  const activePlan = own > 0 ? { ...planOf([[0]]), userCameras: Array.from({ length: own }, () => camera) } : planOf(cameras);
  useEffect(() => {
    void Promise.all(NAMES.map((_, index) => drawSnapshot(index))).then(setSnapshots);
  }, []);
  return (
    <div style={{ position: 'relative', height: '100vh', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', top: 12, right: 12, width: 104, height: 104, zIndex: 40, background: '#e5575a', borderRadius: 52 }} data-testid="stand-in-gizmo" />
      <SetupOverlay
        activePlan={activePlan}
        userViews={{
          picturesOf: (list) => ({ snapshots: snapshots?.slice(0, list.length) ?? null, trims: TRIMS.slice(0, list.length), problem: null }),
          onShow: () => undefined,
          onPlace: async () => [camera],
          onCancelPlace: () => undefined,
        }}
        snapshots={snapshots}
        trims={TRIMS}
        previewsOf={(plan) => describeSheetPreviews(plan, MEASURED, { engine: { fitSheet, fitAuxGrid }, listCanvases: () => CANVASES })}
        catalog={{ gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: KNOWN_MODELS.filter((model) => model.provider === 'openai'), openrouter: [] }}
        hasKey={{ gemini: true, openai: true, openrouter: false }}
        maxTextureSize={8192}
        today="2026-11-02"
        savedSetups={saved}
        onConfirm={() => undefined}
        onCancel={() => undefined}
        onSaveSetup={(name, plan) => setSaved((list) => [...list.filter((entry) => entry.name !== name), { name, plan }])}
        onDeleteSetup={(name) => setSaved((list) => list.filter((entry) => entry.name !== name))}
        atlasRender={render}
        onAtlasRenderChange={setRender}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Page />);
