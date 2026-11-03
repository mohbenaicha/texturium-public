import { createMeshEditStore } from '../../src/meshEdit/meshEditStore';
import { startMeshEdit, type RunningMeshEdit } from '../../src/meshEdit/view/startMeshEdit';
import { createViewport, DEFAULT_VIEWPORT_SETTINGS } from '../../src/viewport';

const container = document.getElementById('container')!;
const viewport = createViewport(container, { settings: { ...DEFAULT_VIEWPORT_SETTINGS, grid: false } });
const store = createMeshEditStore();
let running: RunningMeshEdit | null = null;

function readPixels(): Uint8Array {
  const gl = viewport.renderer.getContext();
  viewport.renderer.render(viewport.scene, viewport.camera);
  const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
  gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  return pixels;
}

// How many pixels are a given colour: used to see the green hidden overlay and the outline.
function countGreenish(): number {
  const pixels = readPixels();
  let count = 0;
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 1]! > pixels[i]! + 25 && pixels[i + 1]! > pixels[i + 2]! + 25) count += 1;
  return count;
}

function requireRunning(): RunningMeshEdit {
  if (running === null) throw new Error('mesh edit not started');
  return running;
}

Object.assign(window, {
  meshHarness: {
    async load(fileName: string) {
      const bytes = await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer();
      const result = await viewport.loadModelAsset(bytes);
      return result.ok ? { ok: true as const } : { ok: false as const, message: result.error.message };
    },
    start() {
      const asset = viewport.modelAsset();
      if (asset === undefined) return { ok: false as const, reason: 'no model' };
      const result = startMeshEdit(viewport, asset, store);
      if (!result.ok) return { ok: false as const, reason: JSON.stringify(result.reason) };
      running = result.value;
      return { ok: true as const, elements: running.session.elementCount() };
    },
    stop() {
      requireRunning().dispose();
      running = null;
    },
    state: () => {
      const s = store.getState();
      const session = requireRunning().session;
      return { selected: s.selected, canUndo: s.canUndo, hasChanges: s.hasChanges, tool: s.tool, gizmo: s.gizmo, phase: s.transform.phase, notice: s.notice?.text ?? null, hidden: Array.from({ length: session.elementCount() }, (_, i) => i + 1).filter((id) => session.isHidden(id)).length, elements: session.elementCount() };
    },
    selectAll: () => {
      const session = requireRunning().session;
      session.select('replace', Array.from({ length: session.elementCount() }, (_, i) => i + 1));
    },
    hideSelection: () => requireRunning().session.hide([...requireRunning().session.selection()]),
    showAll: () => requireRunning().session.showAll(),
    undo: () => requireRunning().session.undo(),
    merge: (distance: number) => {
      const result = requireRunning().merge(distance);
      return { ok: result.ok, notice: store.getState().notice?.text ?? null };
    },
    setTool: (tool: 'box' | 'lasso') => requireRunning().setTool(tool),
    setGizmo: (operation: 'move' | 'rotate' | 'scale') => requireRunning().setGizmo(operation),
    greenPixels: countGreenish,
    // Counts the pixels of a screenshot (a data URL) within `tolerance` of a colour: the outline is a flat colour, so an exact match tells it from the tint.
    async countColour(dataUrl: string, r: number, g: number, b: number, tolerance: number): Promise<number> {
      const image = new Image();
      image.src = dataUrl;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, image.width, image.height).data;
      let count = 0;
      for (let i = 0; i < pixels.length; i += 4) if (Math.abs(pixels[i]! - r) <= tolerance && Math.abs(pixels[i + 1]! - g) <= tolerance && Math.abs(pixels[i + 2]! - b) <= tolerance) count += 1;
      return count;
    },
    clearSelection: () => requireRunning().session.select('replace', []),
    frame: () => {
      viewport.invalidate();
    },
    canvasRect: () => {
      const rect = viewport.handle.canvasElement.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    },
  },
});
