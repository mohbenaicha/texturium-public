import { Box3, type Material, type Object3D, type Scene } from 'three';
import type { CameraRig } from './cameraRig';
import { loadModelAsset, type ModelAsset } from './loadModelAsset';
import { createLitLook } from './litLook';
import type { MaskOverlayState } from './maskOverlay';
import type { GpuPatcher, GreyRect, OverrideChannel, OverridePicture } from './materialPictures';
import { createMapAdjustUniforms, setMapAdjust } from './mapAdjustUniforms';
import { createModelGeometry, type GeometryReplacement } from './modelGeometry';
import { createModelOverlays } from './modelOverlays';
import { createShadingModes, type ShadingMode } from './shadingModes';
import { createShownPictures } from './shownPictures';
import type { ViewportResult } from './viewportError';
import { clampViewportSettings, type ViewportSettings } from './viewportSettings';

export type { GeometryReplacement } from './modelGeometry';

interface ModelHostOptions {
  scene: Scene;
  rig: CameraRig;
  invalidate(): void;
  onFramed(): void; // the camera was moved to frame a new model
  onBounds?(box: Box3 | null): void; // the box of the shown model, or null when there is none (the ground grid follows it)
  settings: ViewportSettings;
}

interface ModelHost {
  load(glb: ArrayBuffer): Promise<ViewportResult<ModelAsset>>;
  replaceGeometry(replacements: readonly GeometryReplacement[]): boolean; // swaps edited geometry into the shown model without loading it again, as loading the saved file would draw it; false (nothing changed) when no model is shown or a mesh is unknown
  unload(): void;
  setShadingMode(mode: ShadingMode): void;
  setProjectionMaterial(material: Material | null): void; // replaces the look while set; the shading mode is kept and comes back on clearing
  setFlashMaterial(material: Material | null): void; // laid over the current look as translucent copies of the meshes, for a moment; null takes it away
  replacePictureBitmap(pictureId: string, bitmap: ImageBitmap): boolean; // normal-reauthor R12: new pixels for a picture already shown; false (bitmap not taken) when it is not shown
  patchPictureRects(pictureId: string, size: number, rects: readonly GreyRect[], renderer: GpuPatcher): boolean; // mask-bake-session R10: new grey texels for a picture already shown; false (nothing written) when it cannot be patched
  setMaterialPicture(materialIndex: number, channel: OverrideChannel, picture: OverridePicture | null): void; // lays a picture over one channel of one material (null takes it off); the viewport owns the bitmap
  setMaskOverlay(state: MaskOverlayState | null): void; // mask-mode R20: translucent mask colours over the model, in every shading look; null takes them away
  setSettings(patch: Partial<ViewportSettings>): void;
  settings(): ViewportSettings;
  root(): Object3D | undefined; // the shown model, for picking
  asset(): ModelAsset | undefined; // the shown model with its meshes (mesh edit)
  lockGeometry(locked: boolean): void; // while locked auto smooth leaves the meshes' geometry alone (the mesh edit mode owns it); unlocking applies the current angle
  refreshGeometry(): void; // the caller swapped the meshes' geometry: the wireframe overlay and the faceted flag follow it
  dispose(): void;
}

// Owns the model in the scene: loading and replacing it, its shading look and metal/rough adjustment. Its geometry, overlays and pictures have their own modules.
export function createModelHost({ scene, rig, invalidate, onFramed, onBounds, settings: initial }: ModelHostOptions): ModelHost {
  let settings = clampViewportSettings(initial);
  let mode: ShadingMode = 'lit';
  const adjust = createMapAdjustUniforms(settings.mapAdjust);
  const modes = createShadingModes(adjust);
  const litLook = createLitLook(adjust);
  let current: { asset: ModelAsset; overlays: ReturnType<typeof createModelOverlays> } | undefined;
  let maskState: MaskOverlayState | null = null; // kept across models: a reloaded model shows the same masks again
  let projectionMaterial: Material | null = null;

  // What the model shows: the projection material, else the chosen shading mode. A flash is laid over either, not swapped in.
  const showLook = (): void => {
    if (!current) return;
    if (projectionMaterial) modes.applyMaterial(current.asset.root, projectionMaterial);
    else modes.apply(current.asset.root, mode);
    invalidate();
  };

  // A picture was laid over (or taken off) a source material: the flat looks copied its maps at build, so they are built again.
  const pictures = createShownPictures(() => {
    if (!current) return;
    modes.refresh(current.asset.root);
    showLook();
  });

  // The geometry was swapped by auto smooth: the faceted flag depends on the normals, and the overlays share the geometry.
  const showRebuiltGeometry = (): void => {
    if (!current) return;
    modes.setFlatShading(current.asset.root, settings.flatShading);
    current.overlays.rebuildGeometryCopies(settings.wireframe, maskState);
    invalidate();
  };

  const geometry = createModelGeometry({ onSwapping: () => current?.overlays.dropGeometryCopies(), onRebuilt: showRebuiltGeometry });

  const unload = (): void => {
    if (!current) return;
    const { asset, overlays } = current;
    current = undefined;
    scene.remove(asset.root);
    overlays.dispose();
    geometry.dispose(asset);
    litLook.detach(asset.root);
    modes.dispose(asset.root);
    pictures.detach(); // the file's own maps go back before the asset frees what is on its materials
    asset.dispose();
    onBounds?.(null);
    invalidate();
  };

  return {
    async load(glb) {
      const result = await loadModelAsset(glb);
      if (!result.ok) return result;
      unload();
      const asset = result.value;
      geometry.smooth(asset, settings.smoothAngleDeg);
      const overlays = createModelOverlays(asset.root);
      litLook.attach(asset.root);
      current = { asset, overlays };
      pictures.attach(asset.sourceMaterials);
      overlays.setMasks(maskState);
      scene.add(asset.root);
      overlays.setWireframe(settings.wireframe);
      showLook();
      modes.setFlatShading(asset.root, settings.flatShading);
      const bounds = new Box3().setFromObject(asset.root);
      onBounds?.(bounds);
      rig.frameBounds(bounds);
      onFramed();
      invalidate();
      return result;
    },
    replaceGeometry(replacements) {
      if (!current) return false;
      const bounds = geometry.replace(current.asset, replacements, settings.smoothAngleDeg);
      if (bounds === null) return false;
      onBounds?.(bounds);
      invalidate();
      return true;
    },
    unload,
    setShadingMode(next) {
      mode = next;
      showLook();
      invalidate();
    },
    setProjectionMaterial(material) {
      projectionMaterial = material;
      showLook();
      invalidate();
    },
    setFlashMaterial(material) {
      current?.overlays.flash(material);
      invalidate();
    },
    setMaskOverlay(state) {
      maskState = state;
      current?.overlays.setMasks(state);
      invalidate();
    },
    setMaterialPicture: pictures.set,
    replacePictureBitmap: pictures.replaceBitmap,
    patchPictureRects: pictures.patchRects,
    root: () => current?.asset.root,
    asset: () => current?.asset,
    refreshGeometry: showRebuiltGeometry,
    lockGeometry(locked) {
      geometry.setLocked(locked);
      if (!locked && current) geometry.requestSmoothing(current.asset, settings.smoothAngleDeg);
    },
    setSettings(patch) {
      const before = settings;
      settings = clampViewportSettings({ ...settings, ...patch, mapAdjust: { ...settings.mapAdjust, ...patch.mapAdjust } });
      setMapAdjust(adjust, settings.mapAdjust);
      current?.overlays.setWireframe(settings.wireframe);
      if (current && settings.flatShading !== before.flatShading) modes.setFlatShading(current.asset.root, settings.flatShading);
      if (current && settings.smoothAngleDeg !== before.smoothAngleDeg) geometry.requestSmoothing(current.asset, settings.smoothAngleDeg);
      invalidate();
    },
    settings: () => settings,
    dispose: unload,
  };
}
