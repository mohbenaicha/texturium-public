import {
  AmbientLight,
  BufferGeometry,
  Camera,
  DataTexture,
  DoubleSide,
  DirectionalLight,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type OrthographicCamera,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  UnsignedByteType,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { chooseCameras, ensureUvs, loadModel } from '../../src/projection/engine/index';
import { captureAtlas } from '../../src/projection/engine/capture/captureAtlas';
import { createSession } from '../../src/projection/engine/session/createSession';
import { computeFaceAreasAndNormals } from '../../src/projection/engine/rig/computeFaceCoverage';
import type { RigCameraRecord } from '../../src/projection/engine/rig/rigTypes';
import { createViewCamera } from '../../src/projection/engine/rig/viewProjection';
import type { ProjectionSetRecord } from '../../src/projection/engine/session/sessionTypes';
import { createDefaultLayerValues } from '../../src/projection/engine/weights/layerValues';

// Experiment for the trimmed atlas (specs/projection/engine R4, R49): checks the assumptions of the crop-and-pad mechanism
// on a real model and the real GPU, before any engine code changes.

// Layer order: Front, Right, Back, Left, Top, Bottom (the weights of R49).
export const WEIGHTS = [0.54, 0.32, 0.43, 0.32, 0.22, 0.22];
const COLOUR_LAYER_SHARE = 0.54;
const MAP_SHARE = 0.4;
export const BACKGROUND = 0x30;
export const TRIM_GROWTH = 0.01;
export const PATTERN_PERIODS = [0.032, 0.016, 0.008]; // world units
export const FACING_MIN = 0.6;
export const ERODE_PX = 4;

interface View01 {
  x: number;
  y: number;
  w: number;
  h: number;
}
type RenderKind = 'grey' | 'facing' | 'textured' | 'pattern';

// Top-down RGBA bytes of one view. `view` is the sub-window of the camera's square frustum, in fractions with the origin at
// the top-left; the frustum itself is not changed, only its window.
export function renderView(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  record: RigCameraRecord,
  view: View01,
  widthPx: number,
  heightPx: number,
  kind: RenderKind,
  bake?: { pixels: Uint8Array; sizePx: number },
  period = 0.016,
): Uint8Array {
  const camera = createViewCamera(record) as OrthographicCamera; // the experiment chooses orthographic records
  const { left, right, top, bottom } = record.frustum;
  const width = right - left;
  const height = top - bottom;
  camera.left = left + view.x * width;
  camera.right = left + (view.x + view.w) * width;
  camera.top = top - view.y * height;
  camera.bottom = top - (view.y + view.h) * height;
  camera.updateProjectionMatrix();

  const scene = new Scene();
  const light = new DirectionalLight(0xffffff, 2.4);
  let texture: DataTexture | undefined;
  let material: MeshLambertMaterial | MeshBasicMaterial | ShaderMaterial;
  if (kind === 'grey') {
    material = new MeshLambertMaterial({ color: 0xb8b8b8 });
    scene.add(light, light.target, new AmbientLight(0xffffff, 0.9));
    light.position.fromArray(record.position);
    light.target.position.copy(new Vector3().fromArray(record.target));
  } else if (kind === 'facing') {
    material = new ShaderMaterial({
      vertexShader: 'varying vec3 vN; void main() { vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec3 vN; void main() { gl_FragColor = vec4(vec3(abs(normalize(vN).z)), 1.0); }',
    });
  } else if (kind === 'pattern') {
    // An unlit pattern fixed in world space, so every view shows the same surface the same way (an ideal consistent image model).
    material = new ShaderMaterial({
      uniforms: { uK: { value: (2 * Math.PI) / period } },
      vertexShader: 'varying vec3 vWorld; void main() { vWorld = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader:
        'uniform float uK; varying vec3 vWorld; void main() { float v = 0.5 + 0.2 * sin(uK * vWorld.x) + 0.2 * sin(uK * vWorld.y) + 0.1 * sin(uK * vWorld.z); gl_FragColor = vec4(vec3(v), 1.0); }',
    });
  } else {
    texture = new DataTexture(new Uint8Array(bake!.pixels), bake!.sizePx, bake!.sizePx, RGBAFormat, UnsignedByteType);
    texture.colorSpace = SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.needsUpdate = true;
    material = new MeshBasicMaterial({ map: texture });
  }
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const target = new WebGLRenderTarget(widthPx, heightPx, {
    depthBuffer: true,
    generateMipmaps: false,
    ...(kind === 'facing' ? {} : { colorSpace: SRGBColorSpace }),
  });
  const previousTarget = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(target);
    renderer.setClearColor(kind === 'grey' || kind === 'pattern' ? BACKGROUND * 0x010101 : 0x000000, 1);
    renderer.clear();
    renderer.render(scene, camera);
    const bottomUp = new Uint8Array(widthPx * heightPx * 4);
    renderer.readRenderTargetPixels(target, 0, 0, widthPx, heightPx, bottomUp);
    const topDown = new Uint8Array(bottomUp.length);
    const rowBytes = widthPx * 4;
    for (let row = 0; row < heightPx; row += 1) topDown.set(bottomUp.subarray((heightPx - 1 - row) * rowBytes, (heightPx - row) * rowBytes), row * rowBytes);
    return topDown;
  } finally {
    renderer.setRenderTarget(previousTarget);
    target.dispose();
    material.dispose();
    texture?.dispose();
  }
}

// The pattern drawn straight into UV space (what a perfect bake would hold), as sRGB bytes in the order of a bake result.
function renderIdealBake(renderer: WebGLRenderer, geometry: BufferGeometry, bakePx: number, period: number): Uint8Array {
  const flat = new BufferGeometry();
  flat.setAttribute('position', geometry.getAttribute('position'));
  flat.setAttribute('uv', geometry.getAttribute('uv'));
  if (geometry.index) flat.setIndex(geometry.index);
  const material = new ShaderMaterial({
    uniforms: { uK: { value: (2 * Math.PI) / period } },
    side: DoubleSide,
    vertexShader: 'varying vec3 vWorld; void main() { vWorld = position; gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); }',
    fragmentShader:
      'uniform float uK; varying vec3 vWorld; void main() { float v = 0.5 + 0.2 * sin(uK * vWorld.x) + 0.2 * sin(uK * vWorld.y) + 0.1 * sin(uK * vWorld.z); gl_FragColor = vec4(vec3(v), 1.0); }',
  });
  const mesh = new Mesh(flat, material);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);
  const target = new WebGLRenderTarget(bakePx, bakePx, { depthBuffer: false, generateMipmaps: false, colorSpace: SRGBColorSpace });
  const previousTarget = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene, new Camera());
    const pixels = new Uint8Array(bakePx * bakePx * 4);
    renderer.readRenderTargetPixels(target, 0, 0, bakePx, bakePx, pixels);
    return pixels;
  } finally {
    renderer.setRenderTarget(previousTarget);
    target.dispose();
    material.dispose();
    flat.dispose();
  }
}

export interface DiffStats {
  pixels: number;
  mean: number;
  p95: number;
  max: number;
  over8Pct: number;
}

// Red-channel difference of two same-size images over the pixels where mask is 1.
export function diffStats(a: Uint8Array, b: Uint8Array, mask: Uint8Array | null): DiffStats {
  const histogram = new Uint32Array(256);
  let count = 0;
  let sum = 0;
  let max = 0;
  let over8 = 0;
  for (let i = 0; i < a.length / 4; i += 1) {
    if (mask && mask[i] === 0) continue;
    const d = Math.abs(a[i * 4]! - b[i * 4]!);
    histogram[d] = histogram[d]! + 1;
    count += 1;
    sum += d;
    max = Math.max(max, d);
    if (d > 8) over8 += 1;
  }
  let seen = 0;
  let p95 = 0;
  for (let d = 0; d < 256; d += 1) {
    seen += histogram[d]!;
    if (seen >= count * 0.95) {
      p95 = d;
      break;
    }
  }
  const round = (value: number) => Math.round(value * 1000) / 1000;
  return { pixels: count, mean: round(count ? sum / count : 0), p95, max, over8Pct: round(count ? (100 * over8) / count : 0) };
}

// 1 where the model is drawn (any channel above the clear colour) and every pixel within `radius` also is.
export function erodedModelMask(facing: Uint8Array, sizePx: number, radius: number): Uint8Array {
  const model = new Uint8Array(sizePx * sizePx);
  for (let i = 0; i < model.length; i += 1) model[i] = facing[i * 4]! > 0 ? 1 : 0;
  const out = new Uint8Array(model.length);
  for (let y = radius; y < sizePx - radius; y += 1) {
    for (let x = radius; x < sizePx - radius; x += 1) {
      let all = 1;
      for (let dy = -radius; dy <= radius && all; dy += radius) {
        for (let dx = -radius; dx <= radius; dx += radius) {
          if (model[(y + dy) * sizePx + x + dx] === 0) {
            all = 0;
            break;
          }
        }
      }
      out[y * sizePx + x] = all;
    }
  }
  return out;
}

export interface ViewReport {
  view: string;
  squarePx: number;
  trim: { x: number; y: number; w: number; h: number };
  trimAreaPct: number; // share of the square the trim rectangle keeps
  subWindowVsCrop: DiffStats; // sub-window render against the crop of the full square render
  padBackVsFull: DiffStats; // trimmed tile pasted back onto the background against the full square render
  silhouetteOutsideTrimPx: number;
  frustumSide: number; // world units
  atlasTexelWorld: number; // world size of one atlas pixel of this view
  colourLayerTexelWorld: number; // one pixel of the L x L colour layer
  depthMapTexelWorld: number; // one pixel of the t x t depth map
}

export interface RoundTripReport {
  period: number; // world units
  bakePx: number;
  // relativeError 1 = the pattern is lost, 0 = exact; controlError is the same with a perfect bake (resampling alone)
  perView: { view: string; interior: DiffStats; relativeError: number; controlError: number }[];
}

// Mean absolute deviation of the red channel from its mean, over the mask: the pattern's own contrast.
export function contrastOf(a: Uint8Array, mask: Uint8Array): number {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < mask.length; i += 1) {
    if (mask[i] === 0) continue;
    sum += a[i * 4]!;
    count += 1;
  }
  const mean = sum / Math.max(1, count);
  let deviation = 0;
  for (let i = 0; i < mask.length; i += 1) if (mask[i] !== 0) deviation += Math.abs(a[i * 4]! - mean);
  return deviation / Math.max(1, count);
}

export interface TrimExperimentReport {
  ok: boolean;
  errorCode?: string;
  errorMessage?: string;
  atlasPx: number;
  mapShare: number;
  layerPx: number;
  mapPx: number;
  surfaceArea?: number;
  uvCoverage?: number;
  bakeTexelWorld?: Record<string, number>;
  squaresAreaPct?: number; // the six core squares as a share of the atlas (the old layout)
  trimmedAreaPct?: number; // the six core trim rectangles as a share of the atlas
  views?: ViewReport[];
  roundTrips?: RoundTripReport[];
}

export const VIEW_NAMES =['front', 'right', 'back', 'left', 'top', 'bottom'];

export function silhouetteBounds(grey: Uint8Array, sizePx: number): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = sizePx;
  let minY = sizePx;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < sizePx; y += 1) {
    for (let x = 0; x < sizePx; x += 1) {
      if (grey[(y * sizePx + x) * 4] !== BACKGROUND) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
  }
  return { minX, minY, maxX, maxY };
}

function measureSurface(geometry: BufferGeometry): { surfaceArea: number; uvCoverage: number } {
  const faces = computeFaceAreasAndNormals(geometry);
  const uv = geometry.getAttribute('uv');
  const index = geometry.index!;
  let surfaceArea = 0;
  let uvCoverage = 0;
  for (let face = 0; face < faces.count; face += 1) {
    surfaceArea += faces.areas[face]!;
    const a = index.getX(face * 3);
    const b = index.getX(face * 3 + 1);
    const c = index.getX(face * 3 + 2);
    uvCoverage += Math.abs((uv.getX(b) - uv.getX(a)) * (uv.getY(c) - uv.getY(a)) - (uv.getX(c) - uv.getX(a)) * (uv.getY(b) - uv.getY(a))) / 2;
  }
  return { surfaceArea, uvCoverage };
}

export async function runTrimExperiment(fileName: string, atlasPx: number, bakeSizes: number[]): Promise<TrimExperimentReport> {
  const layerPx = Math.round(COLOUR_LAYER_SHARE * atlasPx);
  const mapPx = Math.round(MAP_SHARE * atlasPx);
  const report: TrimExperimentReport = { ok: false, atlasPx, mapShare: MAP_SHARE, layerPx, mapPx };
  const loaded = await loadModel(await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer());
  if (!loaded.ok) return { ...report, errorCode: loaded.error.code, errorMessage: loaded.error.message };
  let model = loaded.value;
  if (model.meshRecord.uvSource === 'none') {
    const unwrapped = await ensureUvs(model, { resolution: 2048, paddingTexels: 3 });
    if (!unwrapped.ok) return { ...report, errorCode: unwrapped.error.code, errorMessage: unwrapped.error.message };
    model = unwrapped.value;
  }
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    const chosen = chooseCameras(renderer, model, { stopRule: 'count', count: 0, maxAux: 30, extraCandidates: false });
    if (!chosen.ok) return { ...report, errorCode: chosen.error.code, errorMessage: chosen.error.message };
    const cores = chosen.value.cameras.slice(0, 6);
    const { surfaceArea, uvCoverage } = measureSurface(model.geometry);
    const bakeTexelWorld: Record<string, number> = {};
    for (const bakePx of bakeSizes) bakeTexelWorld[String(bakePx)] = Math.sqrt(surfaceArea / (uvCoverage * bakePx * bakePx));

    const views: ViewReport[] = [];
    const fulls: Uint8Array[] = [];
    const squares: number[] = [];
    let trimmedPx = 0;
    let squaresPx = 0;
    cores.forEach((record, i) => {
      const n = Math.floor(WEIGHTS[i]! * atlasPx);
      squares.push(n);
      const full = renderView(renderer, model.geometry, record, { x: 0, y: 0, w: 1, h: 1 }, n, n, 'grey');
      fulls.push(full);
      const b = silhouetteBounds(full, n);
      const grow = Math.ceil(TRIM_GROWTH * n);
      const x0 = Math.max(0, b.minX - grow);
      const y0 = Math.max(0, b.minY - grow);
      const x1 = Math.min(n, b.maxX + 1 + grow);
      const y1 = Math.min(n, b.maxY + 1 + grow);
      const w = x1 - x0;
      const h = y1 - y0;
      const sub = renderView(renderer, model.geometry, record, { x: x0 / n, y: y0 / n, w: w / n, h: h / n }, w, h, 'grey');

      const crop = new Uint8Array(w * h * 4);
      const padded = new Uint8Array(n * n * 4);
      for (let p = 0; p < n * n; p += 1) padded.set([BACKGROUND, BACKGROUND, BACKGROUND, 255], p * 4);
      for (let row = 0; row < h; row += 1) {
        crop.set(full.subarray(((y0 + row) * n + x0) * 4, ((y0 + row) * n + x0 + w) * 4), row * w * 4);
        padded.set(sub.subarray(row * w * 4, (row + 1) * w * 4), ((y0 + row) * n + x0) * 4);
      }
      let outside = 0;
      for (let y = 0; y < n; y += 1) {
        for (let x = 0; x < n; x += 1) {
          if ((x < x0 || x >= x1 || y < y0 || y >= y1) && full[(y * n + x) * 4] !== BACKGROUND) outside += 1;
        }
      }
      const side = record.frustum.right - record.frustum.left;
      trimmedPx += w * h;
      squaresPx += n * n;
      views.push({
        view: VIEW_NAMES[i]!,
        squarePx: n,
        trim: { x: x0, y: y0, w, h },
        trimAreaPct: Math.round((1000 * w * h) / (n * n)) / 10,
        subWindowVsCrop: diffStats(sub, crop, null),
        padBackVsFull: diffStats(padded, full, null),
        silhouetteOutsideTrimPx: outside,
        frustumSide: Math.round(side * 1e4) / 1e4,
        atlasTexelWorld: side / n,
        colourLayerTexelWorld: side / layerPx,
        depthMapTexelWorld: side / mapPx,
      });
    });

    // Round trip through the real engine: the grey atlas stands in for the returned image; one layer is active at a time, so the
    // bake is that view's snapshot, and a textured render from the same camera must match the original snapshot.
    const captured = await captureAtlas(renderer, model, chosen.value, atlasPx);
    if (!captured.ok) return { ...report, errorCode: captured.error.code, errorMessage: captured.error.message };
    const roundTrips: RoundTripReport[] = [];
    const contentPx = captured.value.cameras.slice(0, 6).map((camera) => Math.round(camera.cropRect.w * atlasPx));
    for (const period of PATTERN_PERIODS) {
      // The returned image: the pattern drawn into the same tiles the grey atlas used (the current square layout).
      const canvas = new OffscreenCanvas(atlasPx, atlasPx);
      const context = canvas.getContext('2d')!;
      context.fillStyle = `rgb(${BACKGROUND},${BACKGROUND},${BACKGROUND})`;
      context.fillRect(0, 0, atlasPx, atlasPx);
      const patterns = cores.map((record, i) => {
        const n = contentPx[i]!;
        const pixels = renderView(renderer, model.geometry, record, { x: 0, y: 0, w: 1, h: 1 }, n, n, 'pattern', undefined, period);
        const { x, y } = captured.value.cameras[i]!.cropRect;
        context.putImageData(new ImageData(new Uint8ClampedArray(pixels), n, n), Math.round(x * atlasPx), Math.round(y * atlasPx));
        return pixels;
      });
      const bitmap = await createImageBitmap(canvas);
      const set: ProjectionSetRecord = { id: 'set-1', atlases: [captured.value.atlas], cameras: captured.value.cameras, layerValues: createDefaultLayerValues() };
      for (const bakePx of bakeSizes) {
        const opened = await createSession(renderer, model, set, bitmap, [], {});
        if (!opened.ok) return { ...report, errorCode: opened.error.code, errorMessage: opened.error.message };
        const session = opened.value;
        const ideal = renderIdealBake(renderer, model.geometry, bakePx, period);
        const perView: RoundTripReport['perView'] = [];
        for (let i = 0; i < 6; i += 1) {
          for (let j = 0; j < 6; j += 1) session.setLayerActive(j, j === i);
          const baked = await session.bake({ sizePx: bakePx });
          if (!baked.ok) return { ...report, errorCode: baked.error.code, errorMessage: baked.error.message };
          const n = contentPx[i]!;
          const textured = renderView(renderer, model.geometry, cores[i]!, { x: 0, y: 0, w: 1, h: 1 }, n, n, 'textured', { pixels: new Uint8Array(baked.value.pixels), sizePx: bakePx });
          const facing = renderView(renderer, model.geometry, cores[i]!, { x: 0, y: 0, w: 1, h: 1 }, n, n, 'facing');
          const mask = erodedModelMask(facing, n, ERODE_PX);
          for (let p = 0; p < mask.length; p += 1) if (facing[p * 4]! < FACING_MIN * 255) mask[p] = 0;
          const interior = diffStats(textured, patterns[i]!, mask);
          const contrast = Math.max(1e-6, contrastOf(patterns[i]!, mask));
          const idealTextured = renderView(renderer, model.geometry, cores[i]!, { x: 0, y: 0, w: 1, h: 1 }, n, n, 'textured', { pixels: ideal, sizePx: bakePx });
          const control = diffStats(idealTextured, patterns[i]!, mask);
          perView.push({
            view: VIEW_NAMES[i]!,
            interior,
            relativeError: Math.round((interior.mean / contrast) * 1000) / 1000,
            controlError: Math.round((control.mean / contrast) * 1000) / 1000,
          });
        }
        session.dispose();
        roundTrips.push({ period, bakePx, perView });
      }
      bitmap.close();
    }
    return {
      ...report,
      ok: true,
      surfaceArea,
      uvCoverage,
      bakeTexelWorld,
      squaresAreaPct: Math.round((1000 * squaresPx) / (atlasPx * atlasPx)) / 10,
      trimmedAreaPct: Math.round((1000 * trimmedPx) / (atlasPx * atlasPx)) / 10,
      views,
      roundTrips,
    };
  } finally {
    renderer.dispose();
  }
}
