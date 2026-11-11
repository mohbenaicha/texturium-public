import { Box3, BoxGeometry, Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { createViewport, type Projection, type ViewAxis } from '../../src/viewport';

// A viewport in a full-page container showing one red cube, with hooks the Playwright spec drives.
const container = document.getElementById('container')!;
const viewport = createViewport(container);
viewport.scene.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: 0xff0000, toneMapped: false }) /* the viewport tone-maps; the pixel checks want the raw colour */));
viewport.invalidate();

const events: string[] = [];
viewport.on('context-lost', () => events.push('context-lost'));
viewport.on('context-restored', () => events.push('context-restored'));

// Counts every draw (three's own frame counter restarts when a context is restored).
let draws = 0;
const drawScene = viewport.renderer.render.bind(viewport.renderer);
viewport.renderer.render = (...args: Parameters<typeof drawScene>): void => {
  draws++;
  drawScene(...args);
};

function readCenterPixel(): number[] {
  const gl = viewport.renderer.getContext();
  viewport.renderer.render(viewport.scene, viewport.camera);
  const pixel = new Uint8Array(4);
  gl.readPixels(Math.floor(gl.drawingBufferWidth / 2), Math.floor(gl.drawingBufferHeight / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  return Array.from(pixel);
}

function loseContext(): void {
  viewport.renderer.extensions.get('WEBGL_lose_context').loseContext();
}

function restoreContext(): void {
  viewport.renderer.extensions.get('WEBGL_lose_context').restoreContext();
}

const rig = viewport.cameraRig;
Object.assign(window, {
  cameraHarness: {
    cameraState: () => ({
      position: rig.perspective.position.toArray(),
      target: rig.target.toArray(),
      projection: rig.projection,
      distance: rig.distance(),
    }),
    contextMenuPrevented: (): boolean => {
      const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      viewport.renderer.domElement.dispatchEvent(event);
      return event.defaultPrevented;
    },
    snapToAxis: (axis: ViewAxis): void => viewport.snapToAxis(axis),
    setProjection: (projection: Projection): void => viewport.setProjection(projection),
    resetView: (): void => viewport.resetView(),
    frameBounds: (min: number[], max: number[]): void => viewport.frameBounds(new Box3(new Vector3(...(min as [number, number, number])), new Vector3(...(max as [number, number, number])))),
    // The model calls that must do nothing, and not throw, while no model was ever loaded (prep R35).
    callsWithoutModel: (): { error: string | null; modelAssetUndefined: boolean; replaced: boolean } => {
      try {
        viewport.unloadModel();
        viewport.setProjectionMaterial(null);
        viewport.setMaterialPicture(0, 'albedo', null);
        viewport.lockModelGeometry(true);
        viewport.lockModelGeometry(false);
        viewport.refreshModelGeometry();
        return { error: null, modelAssetUndefined: viewport.modelAsset() === undefined, replaced: viewport.replaceModelGeometry([]) };
      } catch (error) {
        return { error: String(error), modelAssetUndefined: false, replaced: true };
      }
    },
    viewDirection: () => rig.target.clone().sub(rig.perspective.position).normalize().toArray(),
    orthoHeight: (): number => rig.orthographic.top - rig.orthographic.bottom,
    perspectiveHeightAtTarget: (): number => 2 * rig.distance() * Math.tan((rig.perspective.fov * Math.PI) / 360),
  },
});

Object.assign(window, {
  viewportHarness: {
    viewport,
    container,
    events,
    readCenterPixel,
    loseContext,
    restoreContext,
    frames: (): number => draws,
    canvasSize: (): { width: number; height: number; cssWidth: number; cssHeight: number } => {
      const canvas = viewport.renderer.domElement;
      return { width: canvas.width, height: canvas.height, cssWidth: canvas.clientWidth, cssHeight: canvas.clientHeight };
    },
  },
});
