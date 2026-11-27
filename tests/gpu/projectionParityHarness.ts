// P3 step 0: everything the projection engine draws or reports for one fixed script, as hashes and numbers, so a refactor that changes any
// pixel is caught against a recorded golden (projectionParity.spec.ts). The seam is createSession and the public ProjectionSession methods,
// plus chooseCameras, captureAtlas and buildSessionGpu for the entry-time allocations.
import { Color, WebGLRenderTarget, type ShaderMaterial, type WebGLRenderer } from 'three';
import { captureAtlas } from '../../src/projection/engine/capture/captureAtlas';
import type { LoadedModel } from '../../src/projection/engine/model/modelTypes';
import type { ProjectionSession } from '../../src/projection/engine/ProjectionSession';
import { sourceFromBitmap } from '../../src/projection/engine/reproject/imageSource';
import { computeCutCos } from '../../src/projection/engine/reproject/maxAngle';
import { chooseCameras } from '../../src/projection/engine/rig/chooseCameras';
import { buildSessionGpu } from '../../src/projection/engine/session/buildSessionResources';
import { createSession } from '../../src/projection/engine/session/createSession';
import type { ProjectionSetRecord } from '../../src/projection/engine/session/sessionTypes';
import { previewCamera, renderModel, sha256Hex, snapshotLedger, WatchedLedger } from './bakeHarness';
import { findSurfacePoint, paintStroke, prepareInputs } from './sessionHarness';

const MODEL_FILE = 'T-skarrik-21k.glb';
const AUX_COUNT = 4;
const BAKE_PX = 2048;
const SMALL_BAKE_PX = 1024;
const LABEL_PX = 1024;
const VIEWS: [number, number][] = [[30, 20], [150, -60], [270, 35]]; // azimuth, elevation (degrees)
const MASK_COLOURS = ['#dc3c3c', '#3cc846', '#3c50dc', '#e6d232', '#c846c8', '#3cd2d2']; // the solid tile colours of prepareInputs

type Kind = 'albedo' | 'mask';
type Inputs = Exclude<Awaited<ReturnType<typeof prepareInputs>>, { errorCode: string }>;

export interface BakeLook {
  pixels: string;
  touched: string;
  fillStats: unknown;
}

export interface Looks {
  bakeSmall: BakeLook; // 1024, no hidden mask, so no start of that size: unreached texels are black
  bake: BakeLook; // 2048, fill off, hidden mask (and the start image in the albedo set)
  bakeFilled: BakeLook; // 2048, fill on, hidden mask (and the start image in the albedo set)
  coverage512: string;
  coverage1024: string;
  preview: string;
  display: Record<string, string>;
}

export interface SetRun {
  memoryMiB: Record<string, number>; // before the context loss, after each action
  looks: Looks;
  exported: { layerValues: number[]; maxAngleDeg: number | null; tileKeys: string[]; tiles: string };
  snapshot: Record<string, unknown>;
  rebuilt: {
    asRebuilt: string; // the display material right after rebuild(), before anything is switched again
    looks: Looks;
    exportedTileCount: number;
    snapshot: Record<string, unknown>;
    memoryMiB: number; // not part of the golden (see the spec)
  };
}

export interface ParityRun {
  inputs: { cameras: string; atlas: string; atlasPixels: string; cameraCount: number };
  auxEntry: { ledger: Record<string, number>; peakBytes: number; ledgerAfterDispose: Record<string, number> };
  albedo: SetRun;
  mask: SetRun;
}

const must = <T>(result: { ok: true; value: T } | { ok: false; error: { code: string; message: string } }, what: string): T => {
  if (!result.ok) throw new Error(`${what}: ${result.error.code} ${result.error.message}`);
  return result.value;
};

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

async function hashBitmap(bitmap: ImageBitmap): Promise<string> {
  const { width, height } = bitmap;
  const context = new OffscreenCanvas(width, height).getContext('2d')!;
  context.drawImage(bitmap, 0, 0);
  const pixels = context.getImageData(0, 0, width, height).data;
  bitmap.close();
  return `${width}x${height}:${await sha256Hex(pixels)}`;
}

function hashRender(renderer: WebGLRenderer, model: LoadedModel, material: ShaderMaterial): Promise<string> {
  const shots = VIEWS.map(([azimuth, elevation]) => renderModel(renderer, model.geometry, material, previewCamera(model.geometry, azimuth, elevation), false) as Uint8Array);
  const all = new Uint8Array(shots.reduce((sum, shot) => sum + shot.length, 0));
  shots.reduce((at, shot) => (all.set(shot, at), at + shot.length), 0);
  return sha256Hex(all);
}

function startImage(sizePx: number): { width: number; height: number; data: Uint8ClampedArray } {
  const data = new Uint8ClampedArray(sizePx * sizePx * 4);
  for (let y = 0; y < sizePx; y += 1) {
    for (let x = 0; x < sizePx; x += 1) data.set([(x >> 3) & 255, (y >> 3) & 255, ((x >> 7) + (y >> 7)) % 2 === 0 ? 250 : 20, 255], (y * sizePx + x) * 4);
  }
  return { width: sizePx, height: sizePx, data };
}

// Labels 0 to 5 in vertical stripes, with a band of "no mask" (255).
function existingLabels(sizePx: number): { labels: Uint8Array; palette: { label: number; hex: string }[] } {
  const labels = new Uint8Array(sizePx * sizePx);
  for (let t = 0; t < labels.length; t += 1) {
    const stripe = Math.floor((t % sizePx) / 37) % 7;
    labels[t] = stripe === 6 ? 255 : stripe;
  }
  // each label takes another colour than the same label's tile, so the existing view differs from the blend
  return { labels, palette: MASK_COLOURS.map((_, label) => ({ label, hex: MASK_COLOURS[(label + 2) % MASK_COLOURS.length]! })) };
}

// A rectangle of hidden texels in the bake's UV square.
function hiddenMask(sizePx: number): Uint8Array {
  const hidden = new Uint8Array(sizePx * sizePx);
  for (let y = 0; y < sizePx / 2; y += 1) hidden.fill(1, y * sizePx, y * sizePx + sizePx / 4);
  return hidden;
}

async function underlayPicture(): Promise<ImageBitmap> {
  const canvas = new OffscreenCanvas(512, 512);
  const context = canvas.getContext('2d')!;
  for (let i = 0; i < 64; i += 1) {
    context.fillStyle = `rgb(${(i * 37) % 256}, ${(i * 91) % 256}, ${(i * 53) % 256})`;
    context.fillRect((i % 8) * 64, Math.floor(i / 8) * 64, 64, 64);
  }
  return createImageBitmap(canvas);
}

async function bakeLook(session: ProjectionSession, options: { sizePx: number; fill?: boolean; hiddenTexels?: Uint8Array }): Promise<BakeLook> {
  const baked = must(await session.bake(options), 'bake');
  return { pixels: await sha256Hex(baked.pixels), touched: await sha256Hex(baked.touched), fillStats: baked.fillStats };
}

// The display variants, in a fixed order. It ends as it began: existing view on, debug off, and for a mask set opacity 0.5.
async function displayLooks(session: ProjectionSession, inputs: Inputs, kind: Kind): Promise<Record<string, string>> {
  const { renderer, model } = inputs;
  const shot = (): Promise<string> => hashRender(renderer, model, session.displayMaterial);
  const looks: Record<string, string> = {};
  must(session.setExistingView(false), 'existing off');
  if (kind === 'mask') {
    must(session.setMaskOpacity(1), 'opacity 1');
    looks['blendOpaque'] = await shot();
    must(session.setMaskOpacity(0.5), 'opacity 0.5');
  }
  looks['blend'] = await shot();
  must(session.setExistingView(true), 'existing on');
  looks['existing'] = await shot();
  must(session.setDebugProjection(true), 'debug on');
  looks['debug'] = await shot();
  must(session.setDebugProjection(false), 'debug off');
  must(session.setExistingView(true), 'existing on again');
  looks['layerCoverage1'] = await hashRender(renderer, model, must(session.layerCoverageMaterial(1), 'layer coverage'));
  return looks;
}

// `memory` gets the ledger total after each action when given.
async function observe(session: ProjectionSession, inputs: Inputs, kind: Kind, memory?: Record<string, number>): Promise<Looks> {
  const note = (step: string): void => {
    if (memory) memory[step] = session.getSnapshot().memoryMiB;
  };
  const hiddenTexels = hiddenMask(BAKE_PX);
  const bakeSmall = await bakeLook(session, { sizePx: SMALL_BAKE_PX });
  note('bakeSmall');
  const bake = await bakeLook(session, { sizePx: BAKE_PX, hiddenTexels });
  note('bake');
  const bakeFilled = await bakeLook(session, { sizePx: BAKE_PX, fill: true, hiddenTexels });
  note('bakeFilled');
  const coverage512 = await hashBitmap(must(await session.coverageMask(512), 'coverage 512'));
  note('coverage512');
  const coverage1024 = await hashBitmap(must(await session.coverageMask(1024), 'coverage 1024'));
  note('coverage1024');
  const preview = await hashBitmap(must(await session.layerWeightPreview(0, 192), 'preview'));
  note('preview');
  const display = await displayLooks(session, inputs, kind);
  note('display');
  return { bakeSmall, bake, bakeFilled, coverage512, coverage1024, preview, display };
}

function snapshotOf(session: ProjectionSession): Record<string, unknown> {
  return JSON.parse(JSON.stringify({ ...session.getSnapshot(), memoryMiB: undefined })) as Record<string, unknown>; // memory is compared on its own
}

async function exportLook(session: ProjectionSession): Promise<SetRun['exported']> {
  const state = must(session.exportState(), 'export');
  const tiles = [...state.changedBrushTiles].sort((a, b) => a.layerIndex - b.layerIndex || a.ty - b.ty || a.tx - b.tx);
  const parts = await Promise.all(tiles.map((tile) => sha256Hex(new Uint8Array(tile.halfFloats.buffer, tile.halfFloats.byteOffset, tile.halfFloats.byteLength))));
  return {
    layerValues: [...state.layerValues.v],
    maxAngleDeg: state.maxAngleDeg ?? null,
    tileKeys: tiles.map((tile) => `${tile.layerIndex}/${tile.tx}/${tile.ty}`),
    tiles: await sha256Hex(encode(parts.join(','))),
  };
}

export async function loseAndRestoreContext(renderer: WebGLRenderer): Promise<void> {
  const canvas = renderer.domElement;
  const lost = new Promise<void>((resolve) => canvas.addEventListener('webglcontextlost', () => resolve(), { once: true }));
  const restored = new Promise<void>((resolve) => canvas.addEventListener('webglcontextrestored', () => resolve(), { once: true }));
  const extension = renderer.getContext().getExtension('WEBGL_lose_context')!;
  extension.loseContext();
  await lost;
  await new Promise<void>((resolve) => setTimeout(resolve, 0)); // the browser allows a restore only after the lost event has finished dispatching
  extension.restoreContext();
  await restored;
}

// The fixed script: layers on, a drag, two strokes, undo, redo, max angle 60.
function runScript(session: ProjectionSession, inputs: Inputs, kind: Kind, note: (step: string) => void): void {
  const { model, set } = inputs;
  const radius = 0.15 * model.bounds.radius;
  for (let layer = 0; layer < 6; layer += 1) must(session.setLayerActive(layer, true), `activate ${layer}`);
  must(session.beginStroke(), 'begin drag');
  must(session.applyLayerDrag({ op: 'add-remove', amount: -0.2 }), 'drag');
  must(session.endStroke(), 'end drag');
  note('drag');
  const first = findSurfacePoint(model, set.cameras[0]!);
  const second = findSurfacePoint(model, set.cameras[1]!);
  if (kind === 'mask') {
    // one active layer in a mask set; Add claims the surface for it
    must(session.setLayerActive(1, true), 'activate 1');
    paintStroke(session, second, 'add', radius, 1);
    must(session.setLayerActive(0, true), 'activate 0');
    paintStroke(session, first, 'add', radius, 1);
  } else {
    paintStroke(session, first, 'remove', radius, 0.8);
    paintStroke(session, second, 'remove', radius, 1);
  }
  note('strokes');
  must(session.undo(), 'undo');
  note('undo');
  must(session.redo(), 'redo');
  note('redo');
  must(session.setMaxAngle(60), 'max angle');
  note('maxAngle');
}

async function runSet(inputs: Inputs, kind: Kind): Promise<SetRun> {
  const { renderer, model, bitmap } = inputs;
  const set: ProjectionSetRecord = kind === 'mask' ? { ...inputs.set, id: 'set-mask', kind: 'mask', palette: MASK_COLOURS.map((hex) => ({ hex })) } : inputs.set;
  const underlay = kind === 'mask' ? await underlayPicture() : undefined;
  const session = must(await createSession(renderer, model, set, bitmap, [], {}, underlay ? { underlay } : {}), 'createSession');
  try {
    const memoryMiB: Record<string, number> = {};
    const note = (step: string): void => {
      memoryMiB[step] = session.getSnapshot().memoryMiB;
    };
    note('entry');
    if (kind === 'albedo') must(session.setStart(startImage(BAKE_PX)), 'setStart');
    else must(session.setExistingLabels(existingLabels(LABEL_PX)), 'setExistingLabels');
    note('startHandedOver');
    runScript(session, inputs, kind, note);
    const looks = await observe(session, inputs, kind, memoryMiB);
    const snapshot = snapshotOf(session);
    const exported = await exportLook(session);

    await loseAndRestoreContext(renderer);
    must(await session.rebuild(), 'rebuild');
    const asRebuilt = await hashRender(renderer, model, session.displayMaterial);
    const rebuiltMemory = session.getSnapshot().memoryMiB;
    const rebuiltSnapshot = snapshotOf(session);
    const rebuiltLooks = await observe(session, inputs, kind);
    const exportedTileCount = must(session.exportState(), 'export after rebuild').changedBrushTiles.length;
    return { memoryMiB, looks, exported, snapshot, rebuilt: { asRebuilt, looks: rebuiltLooks, exportedTileCount, snapshot: rebuiltSnapshot, memoryMiB: rebuiltMemory } };
  } finally {
    session.dispose();
  }
}

// Engine R16, R17: what the entry-time chain allocates (ledger names and bytes) and its highest total.
async function auxEntry(inputs: Inputs): Promise<ParityRun['auxEntry']> {
  const { renderer, model, set, bitmap } = inputs;
  const ledger = new WatchedLedger();
  const gpu = await buildSessionGpu(renderer, { geometry: model.geometry, cameras: set.cameras, images: sourceFromBitmap(bitmap), atlases: set.atlases, brushTiles: [], cutCos: { value: computeCutCos(90) } }, ledger);
  if (!gpu.ok) throw new Error(`buildSessionGpu: ${gpu.error.code}`);
  const entry = { ledger: snapshotLedger(ledger), peakBytes: ledger.peakSinceReset };
  gpu.value.dispose();
  return { ...entry, ledgerAfterDispose: snapshotLedger(ledger) };
}

// Engine R4, R9: the cameras chosen and the atlas captured from them.
async function captureLook(inputs: Inputs): Promise<ParityRun['inputs']> {
  const { renderer, model } = inputs;
  const chosen = must(chooseCameras(renderer, model, { stopRule: 'count', count: AUX_COUNT, maxAux: 30, extraCandidates: false }), 'chooseCameras');
  const captured = must(await captureAtlas(renderer, model, chosen, 2048), 'captureAtlas');
  return {
    cameras: await sha256Hex(encode(JSON.stringify(chosen))),
    atlas: await sha256Hex(encode(JSON.stringify([captured.atlas, captured.cameras]))),
    atlasPixels: await hashBitmap(await createImageBitmap(captured.png)),
    cameraCount: captured.cameras.length,
  };
}

export async function runProjectionParity(): Promise<ParityRun> {
  const inputs = await prepareInputs(MODEL_FILE, AUX_COUNT);
  if ('errorCode' in inputs) throw new Error(`prepareInputs: ${inputs.errorCode}`);
  try {
    return {
      inputs: await captureLook(inputs),
      auxEntry: await auxEntry(inputs),
      albedo: await runSet(inputs, 'albedo'),
      mask: await runSet(inputs, 'mask'),
    };
  } finally {
    inputs.close();
  }
}

interface RendererStateCheck {
  call: string;
  targetKept: boolean;
  clearColourKept: boolean;
  clearAlphaKept: boolean;
  autoClearKept: boolean;
}

// Engine R30 (support): the viewport shares the renderer, so a pass must hand it back as it found it.
export async function rendererStateKept(): Promise<RendererStateCheck[]> {
  const inputs = await prepareInputs(MODEL_FILE, AUX_COUNT);
  if ('errorCode' in inputs) throw new Error(`prepareInputs: ${inputs.errorCode}`);
  const { renderer } = inputs;
  const target = new WebGLRenderTarget(16, 16);
  const checks: RendererStateCheck[] = [];
  const check = async (call: string, run: () => unknown): Promise<void> => {
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x336699, 0.25);
    renderer.autoClear = false;
    await run();
    checks.push({
      call,
      targetKept: renderer.getRenderTarget() === target,
      clearColourKept: renderer.getClearColor(new Color()).getHex() === 0x336699,
      clearAlphaKept: renderer.getClearAlpha() === 0.25,
      autoClearKept: renderer.autoClear === false,
    });
  };
  let session: ProjectionSession | undefined;
  try {
    await check('createSession', async () => {
      session = must(await inputs.open(), 'createSession');
    });
    const live = session!;
    await check('stamp', () => paintStroke(live, findSurfacePoint(inputs.model, inputs.set.cameras[0]!), 'remove', 0.15 * inputs.model.bounds.radius, 1));
    await check('bake', async () => must(await live.bake({ sizePx: SMALL_BAKE_PX, fill: true }), 'bake'));
    await check('layerWeightPreview', async () => must(await live.layerWeightPreview(0, 192), 'preview').close());
    await check('coverageMask', async () => must(await live.coverageMask(512), 'coverage').close());
    await check('setDebugProjection', () => must(live.setDebugProjection(true), 'debug on'));
    await check('rebuild', async () => must(await live.rebuild(), 'rebuild'));
  } finally {
    session?.dispose();
    target.dispose();
    inputs.close();
  }
  return checks;
}
