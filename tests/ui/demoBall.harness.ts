import { SphereGeometry } from 'three';
import { importModelFlow } from '../../src/app/importModelFlow';
import { projectHash } from '../../src/app/router';
import { startApp } from '../../src/app/startApp';
import { KNOWN_MODELS } from '../../src/generation';
import { createIndexedDbVaultStorage, KeyVault } from '../../src/keys';
import { paletteFor } from '../../src/materialMasks';
import { loadModel } from '../../src/projection/engine';
import { openBrowserProjectStore } from '../../src/projects/createBrowserProjectStore';
import type { AppBackends } from '../../src/shell/backends/appBackends';
import { loadModelAsset } from '../../src/viewport/loadModelAsset';
import { buildGlb } from '../support/buildGlb';

// The page that builds the bundled "Tutorial ball" (app/tutorial R2, R3): the real app on a UV sphere, with image providers that answer with made colours.
export const BUILDER_PASSWORD = 'harness-password-1';
const KEY = 'harness-api-key-12345';
const COMPONENTS = [
  { name: 'Painted metal', description: 'the top cap of the ball', location: 'top' },
  { name: 'Rubber', description: 'a band around the middle', location: 'middle' },
  { name: 'Wood', description: 'the bottom cap of the ball', location: 'bottom' },
];
// One flat colour per camera, in the order the Default preset's sheets hold them: Front; Back; Right, Left; Top, Bottom.
const SHEET_COLOURS = [['#c8503c'], ['#3c8c5a'], ['#3c6ec8', '#c8a032'], ['#8250b4', '#32a0a0']];

type Stage = 'albedo' | 'masks' | 'normal';
const builder = { stage: 'albedo' as Stage, calls: 0 };

async function drawOver(source: Blob, draw: (context: OffscreenCanvasRenderingContext2D, width: number, height: number, sent: ImageData) => void): Promise<Blob> {
  const bitmap = await createImageBitmap(source);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0);
  const sent = context.getImageData(0, 0, bitmap.width, bitmap.height);
  draw(context, bitmap.width, bitmap.height, sent);
  bitmap.close();
  return canvas.convertToBlob({ type: 'image/png' });
}

// Whether the picture's middle column is all background, so that two views sit side by side.
function isSplitLeftRight({ data, width, height }: ImageData): boolean {
  const same = (at: number): boolean => Math.abs(data[at]! - data[0]!) + Math.abs(data[at + 1]! - data[1]!) + Math.abs(data[at + 2]! - data[2]!) < 12;
  for (let y = 0; y < height; y += 1) if (!same((y * width + (width >> 1)) * 4)) return false;
  return true;
}

function drawGrid(context: OffscreenCanvasRenderingContext2D, width: number, height: number): void {
  context.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  context.lineWidth = 2;
  context.beginPath();
  for (let at = 0; at <= width; at += width / 16) {
    context.moveTo(at, 0);
    context.lineTo(at, height);
  }
  for (let at = 0; at <= height; at += height / 16) {
    context.moveTo(0, at);
    context.lineTo(width, at);
  }
  context.stroke();
}

const colourViews = (sheet: Blob, colours: readonly string[]): Promise<Blob> =>
  drawOver(sheet, (context, width, height, sent) => {
    const across = colours.length > 1 && isSplitLeftRight(sent);
    colours.forEach((colour, index) => {
      context.fillStyle = colour;
      if (across) context.fillRect((width * index) / colours.length, 0, width / colours.length, height);
      else context.fillRect(0, (height * index) / colours.length, width, height / colours.length);
    });
    drawGrid(context, width, height);
  });

const paintBands = (sheet: Blob): Promise<Blob> =>
  drawOver(sheet, (context, width, height) => {
    const palette = paletteFor(COMPONENTS.length);
    palette.forEach((entry, index) => {
      context.fillStyle = entry.hex;
      context.fillRect(0, (height * index) / palette.length, width, height / palette.length + 1);
    });
  });

// A height picture of soft round studs.
const drawHeight = (source: Blob): Promise<Blob> =>
  drawOver(source, (context, width, height) => {
    context.fillStyle = '#606060';
    context.fillRect(0, 0, width, height);
    const step = width / 12;
    for (let y = step / 2; y < height; y += step) {
      for (let x = step / 2; x < width; x += step) {
        const stud = context.createRadialGradient(x, y, 0, x, y, step * 0.35);
        stud.addColorStop(0, '#e0e0e0');
        stud.addColorStop(0.7, '#b0b0b0');
        stud.addColorStop(1, '#606060');
        context.fillStyle = stud;
        context.beginPath();
        context.arc(x, y, step * 0.35, 0, Math.PI * 2);
        context.fill();
      }
    }
  });

const backends = (): AppBackends => ({
  vaultStorage: createIndexedDbVaultStorage(),
  kdfIterations: 1000,
  discoverModels: async (provider) => ({ ok: true, value: KNOWN_MODELS.filter((model) => model.provider === provider) }),
  createPromptEnhancer: () => ({ enhance: async (request) => ({ ok: true, value: builder.stage === 'masks' ? JSON.stringify(COMPONENTS) : request.prompt }) }),
  createImageGenerator: () => ({
    generate: async (request) => {
      const call = builder.calls++; // read before any await: the sheets are asked for in their order
      const sent = request.images[0]!;
      const blob = builder.stage === 'masks' ? await paintBands(sent) : builder.stage === 'normal' ? await drawHeight(sent) : await colourViews(sent, SHEET_COLOURS[call % SHEET_COLOURS.length]!);
      return { ok: true, value: { blob, mimeType: 'image/png' } };
    },
  }),
});

async function start(): Promise<void> {
  const opened = await openBrowserProjectStore();
  if (!opened.ok) throw new Error(opened.error.message);
  const vault = new KeyVault({ storage: createIndexedDbVaultStorage(), requestPassword: async () => ({ password: BUILDER_PASSWORD, confirm: BUILDER_PASSWORD }), kdfIterations: 1000, channel: null });
  await vault.refresh();
  const stored = await vault.setKey('gemini', KEY);
  if (!stored.ok) throw new Error(stored.error.message);

  const sphere = new SphereGeometry(1, 64, 48);
  const glb = buildGlb([{ name: 'Ball', positions: Array.from(sphere.getAttribute('position').array), indices: Array.from(sphere.index!.array), uvs: Array.from(sphere.getAttribute('uv').array) }]);
  const created = await importModelFlow({ name: 'Tutorial ball.glb', arrayBuffer: async () => glb }, { store: opened.value, loadModel, loadModelAsset, name: 'Tutorial ball' });
  if (!created.ok) throw new Error(created.error.message);
  window.localStorage.setItem('texturium.tutorial.done', '1');
  window.localStorage.setItem('texturium.tutorial.demo', ''); // the builder must not import the demo it is making
  window.location.hash = projectHash(created.value.id);

  await startApp(document.getElementById('root')!, { backends: backends(), openStore: async () => ({ ok: true, value: opened.value }) });
  Object.assign(window, { appStarted: true, builder });
}

void start();
