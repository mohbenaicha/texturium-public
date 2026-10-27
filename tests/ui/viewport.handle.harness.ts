import { Color, MeshBasicMaterial } from 'three';
import { createViewport, DEFAULT_VIEWPORT_SETTINGS } from '../../src/viewport';
import { buildTriangleGlb } from '../viewport/glbBuilder';

// One big triangle in the z = 0 plane, centred on the middle of the view and seen in the white albedo look:
// picks, the projection slot, flashes and thumbnails are all checked against it.
const viewport = createViewport(document.getElementById('container')!, { settings: DEFAULT_VIEWPORT_SETTINGS });
viewport.setShadingMode('albedo');
const loaded = viewport.loadModelAsset(buildTriangleGlb({ positions: [-2, -2, 0, 2, -2, 0, 0, 2, 0] }));

const unlit = (hex: number): MeshBasicMaterial => new MeshBasicMaterial({ color: new Color(hex), toneMapped: false });

function centrePixel(): number[] {
  const gl = viewport.renderer.getContext();
  const pixel = new Uint8Array(4);
  gl.readPixels(Math.floor(gl.drawingBufferWidth / 2), Math.floor(gl.drawingBufferHeight / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  return Array.from(pixel);
}

// Every draw reads the middle pixel straight after it, so a flash can be checked frame by frame.
const drawn: number[][] = [];
let recording = false;
const drawScene = viewport.renderer.render.bind(viewport.renderer);
viewport.renderer.render = (...args: Parameters<typeof drawScene>): void => {
  drawScene(...args);
  if (recording) drawn.push(centrePixel());
};

let cameraChanges = 0;
viewport.handle.onCameraChange(() => {
  cameraChanges += 1;
});

Object.assign(window, {
  handleHarness: {
    ready: loaded.then((result) => result.ok),
    canvasRect: (): { left: number; top: number; width: number; height: number } => {
      const rect = viewport.renderer.domElement.getBoundingClientRect();
      return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    },
    pick: (x: number, y: number) => {
      const hit = viewport.handle.pickSurfacePoint(x, y);
      return hit && { point: hit.point.toArray(), normal: hit.normal.toArray() };
    },
    worldRadiusAt: (sizePx: number): number => viewport.handle.worldRadiusAt(viewport.cameraRig.target, sizePx),
    pixelsAt: (radius: number): number => viewport.handle.pixelsAt(viewport.cameraRig.target, radius),
    centre: (): number[] => {
      viewport.renderer.render(viewport.scene, viewport.camera);
      return centrePixel();
    },
    setProjectionMaterial: (hex: number | null): void => viewport.setProjectionMaterial(hex === null ? null : unlit(hex)),
    setShadingMode: (mode: 'lit' | 'albedo'): void => viewport.setShadingMode(mode),
    flash: async (hex: number): Promise<number[][]> => {
      drawn.length = 0;
      recording = true;
      const tint = unlit(hex);
      tint.transparent = true; // the flash moves the opacity, so the tint is laid over the look
      tint.depthWrite = false;
      tint.polygonOffset = true;
      tint.polygonOffsetFactor = -2;
      await viewport.flashMaterial(tint);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      recording = false;
      return drawn.map((pixel) => [...pixel]);
    },
    thumbnail: async () => {
      const blob = await viewport.captureThumbnail();
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
      const first = [pixels[0]!, pixels[1]!, pixels[2]!];
      let differing = 0;
      for (let i = 0; i < pixels.length; i += 4) if (Math.abs(pixels[i]! - first[0]!) + Math.abs(pixels[i + 1]! - first[1]!) + Math.abs(pixels[i + 2]! - first[2]!) > 30) differing += 1;
      return { type: blob.type, width: bitmap.width, height: bitmap.height, differing };
    },
    cameraChanges: (): number => cameraChanges,
    draws: (): number => drawn.length,
  },
});
