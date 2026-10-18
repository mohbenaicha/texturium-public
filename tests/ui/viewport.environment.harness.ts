import { Mesh, MeshStandardMaterial, SphereGeometry } from 'three';
import { createViewport, DEFAULT_VIEWPORT_SETTINGS, type ViewportSettings } from '../../src/viewport';

// A shiny sphere in the viewport: what it reflects shows the light, its rotation and its intensity.
const viewport = createViewport(document.getElementById('container')!, { settings: DEFAULT_VIEWPORT_SETTINGS });
viewport.scene.add(new Mesh(new SphereGeometry(0.5, 48, 32), new MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.2 })));
viewport.invalidate();

const settingsEvents: ViewportSettings[] = [];
viewport.on('settings-changed', (settings) => settingsEvents.push(settings));

let draws = 0;
const drawScene = viewport.renderer.render.bind(viewport.renderer);
viewport.renderer.render = (...args: Parameters<typeof drawScene>): void => {
  draws += 1;
  drawScene(...args);
};

function readPixels(): Uint8Array {
  const gl = viewport.renderer.getContext();
  viewport.renderer.render(viewport.scene, viewport.camera);
  const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
  gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  return pixels;
}

function pixelAt(x: number, y: number): number[] {
  const gl = viewport.renderer.getContext();
  viewport.renderer.render(viewport.scene, viewport.camera);
  const pixel = new Uint8Array(4);
  gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  return Array.from(pixel);
}

Object.assign(window, {
  environmentHarness: {
    setSettings: (patch: Partial<ViewportSettings>): void => viewport.setSettings(patch),
    fingerprint: (): string => {
      const pixels = readPixels();
      let sum = 0;
      for (let i = 0; i < pixels.length; i += 4 * 61) sum = (sum + pixels[i]! * 3 + pixels[i + 1]! * 5 + pixels[i + 2]! * 7) % 1_000_003;
      return String(sum);
    },
    centre: (): number[] => pixelAt(Math.floor(viewport.renderer.domElement.width / 2), Math.floor(viewport.renderer.domElement.height / 2)),
    corner: (): number[] => pixelAt(8, 8),
    brightness: (pixel: number[]): number => pixel[0]! + pixel[1]! + pixel[2]!,
    draws: (): number => draws,
    settingsEvents: (): ViewportSettings[] => settingsEvents,
    projection: (): string => viewport.cameraRig.projection,
    toneMapping: (): number => viewport.renderer.toneMapping,
  },
});
