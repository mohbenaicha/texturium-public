import type { Material, Object3D } from 'three';
import { createFlashOverlay } from './flashOverlay';
import { createMaskOverlay, type MaskOverlayState } from './maskOverlay';
import { createWireframeOverlay } from './wireframeOverlay';

interface ModelOverlays {
  setWireframe(visible: boolean): void;
  flash(material: Material | null): void; // laid over the look as translucent copies of the meshes; null takes it away
  setMasks(state: MaskOverlayState | null): void;
  dropGeometryCopies(): void; // the geometry the flash and mask copies share is about to be freed
  rebuildGeometryCopies(wireframe: boolean, masks: MaskOverlayState | null): void; // the meshes draw other geometry: the copies are built on it again
  dispose(): void;
}

// The copies of one model's meshes drawn on top of it: wireframe, layer flash and mask colours. Each shares its mesh's geometry.
export function createModelOverlays(root: Object3D): ModelOverlays {
  const wireframe = createWireframeOverlay(root);
  const masks = createMaskOverlay(root);
  const flash = createFlashOverlay(root);

  return {
    setWireframe: (visible) => wireframe.setVisible(visible),
    flash: (material) => flash.show(material),
    setMasks: (state) => masks.set(state),
    dropGeometryCopies() {
      flash.show(null); // not built again: a flash is over in a moment
      masks.set(null);
    },
    rebuildGeometryCopies(showWireframe, maskState) {
      wireframe.setVisible(false);
      wireframe.setVisible(showWireframe);
      masks.set(null);
      masks.set(maskState);
    },
    dispose() {
      flash.dispose();
      masks.dispose();
      wireframe.dispose();
    },
  };
}
