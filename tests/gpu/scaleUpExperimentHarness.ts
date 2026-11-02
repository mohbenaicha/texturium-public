import { WebGLRenderer } from 'three';
import { chooseCameras, ensureUvs, loadModel } from '../../src/projection/engine/index';
import { createSession } from '../../src/projection/engine/session/createSession';
import type { ProjectionSetRecord } from '../../src/projection/engine/session/sessionTypes';
import { createDefaultLayerValues } from '../../src/projection/engine/weights/layerValues';
import {
  BACKGROUND,
  contrastOf,
  diffStats,
  erodedModelMask,
  ERODE_PX,
  FACING_MIN,
  PATTERN_PERIODS,
  renderView,
  silhouetteBounds,
  VIEW_NAMES,
  WEIGHTS,
  type DiffStats,
} from './trimExperimentHarness';

// Experiment: scale every trimmed core tile up (aspect kept) until it takes the atlas area of its appointed square, then check
// (1) the tiles still pack into the atlas with the aux tiles, (2) how much detail the views gain in a bake round trip.

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// Tiles are never turned: the spec has no rotation.
const ALLOW_ROTATION = false;

interface Placement extends Rect {
  rotated: boolean;
}

// Maximal rectangles; place() puts one item (turned 90 degrees if that scores better) by one of four scoring rules.
// Rules: 0 best short side, 1 best long side, 2 smallest slot area, 3 lowest then leftmost.
function createPacker(bin: number) {
  let free: Rect[] = [{ x: 0, y: 0, w: bin, h: bin }];
  const intersects = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  return {
    place(itemW: number, itemH: number, rule: number): Placement | null {
      let best: Placement | null = null;
      let bestScore = Infinity;
      for (const rotated of itemW === itemH || !ALLOW_ROTATION ? [false] : [false, true]) {
        const w = rotated ? itemH : itemW;
        const h = rotated ? itemW : itemH;
        for (const slot of free) {
          if (slot.w < w || slot.h < h) continue;
          const short = Math.min(slot.w - w, slot.h - h);
          const long = Math.max(slot.w - w, slot.h - h);
          const score = rule === 0 ? short * 1e6 + long : rule === 1 ? long * 1e6 + short : rule === 2 ? slot.w * slot.h : slot.y * 1e6 + slot.x;
          if (score < bestScore) {
            bestScore = score;
            best = { x: slot.x, y: slot.y, w, h, rotated };
          }
        }
      }
      if (!best) return null;
      const placed = best;
      const next: Rect[] = [];
      for (const slot of free) {
        if (!intersects(slot, placed)) {
          next.push(slot);
          continue;
        }
        if (placed.x > slot.x) next.push({ x: slot.x, y: slot.y, w: placed.x - slot.x, h: slot.h });
        if (placed.x + placed.w < slot.x + slot.w) next.push({ x: placed.x + placed.w, y: slot.y, w: slot.x + slot.w - placed.x - placed.w, h: slot.h });
        if (placed.y > slot.y) next.push({ x: slot.x, y: slot.y, w: slot.w, h: placed.y - slot.y });
        if (placed.y + placed.h < slot.y + slot.h) next.push({ x: slot.x, y: placed.y + placed.h, w: slot.w, h: slot.y + slot.h - placed.y - placed.h });
      }
      free = next.filter((a, i) => !next.some((b, j) => i !== j && b.x <= a.x && b.y <= a.y && b.x + b.w >= a.x + a.w && b.y + b.h >= a.y + a.h && (i > j || a.w * a.h < b.w * b.h)));
      return placed;
    },
  };
}

interface Tile {
  w: number;
  h: number;
}

function permutations(n: number): number[][] {
  const out: number[][] = [];
  const walk = (prefix: number[], rest: number[]) => {
    if (rest.length === 0) out.push(prefix);
    rest.forEach((value, i) => walk([...prefix, value], [...rest.slice(0, i), ...rest.slice(i + 1)]));
  };
  walk([], Array.from({ length: n }, (_, i) => i));
  return out;
}

const CORE_ORDERS = permutations(6);

interface PackResult {
  core: boolean;
  aux: boolean;
  layout?: { name: string; x: number; y: number; w: number; h: number; rotated: boolean }[];
}

// Tries every placement order of the six core tiles (turning allowed) under every scoring rule, then n aux squares of side `a`;
// reports whether the cores fitted and whether the aux squares fitted as well.
export function packSet(cores: Tile[], auxCount: number, aux: number, gap: number, bin: number): PackResult {
  let coreFits = false;
  for (const order of CORE_ORDERS) {
    for (let rule = 0; rule < 4; rule += 1) {
      const packer = createPacker(bin);
      const layout: NonNullable<PackResult['layout']> = [];
      let ok = true;
      for (const i of order) {
        const slot = packer.place(cores[i]!.w + 2 * gap, cores[i]!.h + 2 * gap, rule);
        if (!slot) {
          ok = false;
          break;
        }
        layout.push({ name: VIEW_NAMES[i]!, x: slot.x + gap, y: slot.y + gap, w: slot.w - 2 * gap, h: slot.h - 2 * gap, rotated: slot.rotated });
      }
      if (!ok) continue;
      coreFits = true;
      let auxOk = true;
      for (let k = 0; k < auxCount && auxOk; k += 1) {
        const slot = packer.place(aux + 2 * gap, aux + 2 * gap, rule);
        if (!slot) auxOk = false;
        else layout.push({ name: `aux${k}`, x: slot.x + gap, y: slot.y + gap, w: aux, h: aux, rotated: false });
      }
      if (auxOk) return { core: true, aux: true, layout };
    }
  }
  return { core: coreFits, aux: false };
}

function largestAux(cores: Tile[], auxCount: number, gap: number, bin: number): number {
  let lo = Math.floor(0.07 * bin);
  let hi = Math.floor(0.22 * bin);
  if (!packSet(cores, auxCount, lo, gap, bin).aux) return 0;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (packSet(cores, auxCount, mid, gap, bin).aux) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export interface ScaleUpReport {
  ok: boolean;
  errorMessage?: string;
  atlasPx: number;
  views?: { view: string; squarePx: number; scaledSquarePx: number; k: number; tile: Tile; scaledTile: Tile; subWindowVsCrop: DiffStats; padBackVsFull: DiffStats }[];
  packing?: Record<string, unknown>;
  roundTrips?: { variant: string; period: number; bakePx: number; mean: number; perView: number[] }[];
}

export async function runScaleUpExperiment(fileName: string, atlasPx: number, bakeSizes: number[]): Promise<ScaleUpReport> {
  const report: ScaleUpReport = { ok: false, atlasPx };
  const loaded = await loadModel(await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer());
  if (!loaded.ok) return { ...report, errorMessage: loaded.error.message };
  let model = loaded.value;
  if (model.meshRecord.uvSource === 'none') {
    const unwrapped = await ensureUvs(model, { resolution: 2048, paddingTexels: 3 });
    if (!unwrapped.ok) return { ...report, errorMessage: unwrapped.error.message };
    model = unwrapped.value;
  }
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    const chosen = chooseCameras(renderer, model, { stopRule: 'count', count: 0, maxAux: 30, extraCandidates: false });
    if (!chosen.ok) return { ...report, errorMessage: chosen.error.message };
    const cores = chosen.value.cameras.slice(0, 6);
    const gap = Math.max(1, Math.round(atlasPx / 256));
    const full = { x: 0, y: 0, w: 1, h: 1 };
    const grown = (n: number) => Math.max(Math.ceil(0.01 * n), gap);

    // Trim of each view at the weight scale, and the scale-up factor that fills the appointed area.
    const baseSquare = WEIGHTS.map((weight) => Math.floor(weight * atlasPx));
    const baseTile: Tile[] = [];
    const baseFrac: Rect[] = [];
    cores.forEach((record, i) => {
      const n = baseSquare[i]!;
      const grey = renderView(renderer, model.geometry, record, full, n, n, 'grey');
      const b = silhouetteBounds(grey, n);
      const g = grown(n);
      const x0 = Math.max(0, b.minX - g);
      const y0 = Math.max(0, b.minY - g);
      const x1 = Math.min(n, b.maxX + 1 + g);
      const y1 = Math.min(n, b.maxY + 1 + g);
      baseTile.push({ w: x1 - x0, h: y1 - y0 });
      baseFrac.push({ x: x0 / n, y: y0 / n, w: (x1 - x0) / n, h: (y1 - y0) / n });
    });
    const kFull = baseSquare.map((n, i) => Math.min(Math.sqrt((n * n) / (baseTile[i]!.w * baseTile[i]!.h)), atlasPx / n));

    // Scaled tiles for a shared fraction lambda of the scale-up (lambda 1 = full appointed size).
    const scaledTiles = (lambda: number): Tile[] =>
      baseTile.map((tile, i) => {
        const k = 1 + lambda * (kFull[i]! - 1);
        return { w: Math.round(tile.w * k), h: Math.round(tile.h * k) };
      });
    let lambdaFits = 0;
    if (packSet(scaledTiles(1), 0, 0, gap, atlasPx).core) lambdaFits = 1;
    else {
      let lo = 0;
      let hi = 1;
      for (let step = 0; step < 10; step += 1) {
        const mid = (lo + hi) / 2;
        if (packSet(scaledTiles(mid), 0, 0, gap, atlasPx).core) lo = mid;
        else hi = mid;
      }
      lambdaFits = lo;
    }
    const lambdaAux = (count: number): { lambda: number; aux: number } => {
      for (let step = 0; step <= 16; step += 1) {
        const lambda = 1 - step / 16;
        const aux = largestAux(scaledTiles(lambda), count, gap, atlasPx);
        if (aux >= Math.floor(0.07 * atlasPx)) return { lambda, aux };
      }
      return { lambda: 0, aux: 0 };
    };
    // Per-view tolerance: each view may end up smaller than its full appointed size by at most this share.
    const TOLERANCE = [0.05, 0.1, 0.05, 0.1, 0.1, 0.1];
    const shrink = (t: number) => kFull.map((k, i) => k * (1 - t * TOLERANCE[i]!));
    const tolTiles = (t: number): Tile[] => baseTile.map((tile, i) => ({ w: Math.round(tile.w * shrink(t)[i]!), h: Math.round(tile.h * shrink(t)[i]!) }));
    let tFit = -1;
    if (packSet(tolTiles(1), 0, 0, gap, atlasPx).core) {
      let lo = 0;
      let hi = 1;
      for (let step = 0; step < 10; step += 1) {
        const mid = (lo + hi) / 2;
        if (packSet(tolTiles(mid), 0, 0, gap, atlasPx).core) hi = mid;
        else lo = mid;
      }
      tFit = hi;
    }
    const tolerance = {
      fitsAtFullTolerance: tFit >= 0,
      smallestShrinkShare: tFit,
      belowFullSizePct: tFit >= 0 ? TOLERANCE.map((tol) => Math.round(-tFit * tol * 1000) / 10) : null,
      tiles: tFit >= 0 ? tolTiles(tFit) : null,
      layout: tFit >= 0 ? packSet(tolTiles(tFit), 0, 0, gap, atlasPx).layout : null,
      aux12AtSmallest: tFit >= 0 ? largestAux(tolTiles(tFit), 12, gap, atlasPx) : 0,
      aux30AtSmallest: tFit >= 0 ? largestAux(tolTiles(tFit), 30, gap, atlasPx) : 0,
      aux12AtMaxTolerance: largestAux(tolTiles(1), 12, gap, atlasPx),
      aux30AtMaxTolerance: largestAux(tolTiles(1), 30, gap, atlasPx),
    };
    const area = (tiles: Tile[]) => Math.round((1000 * tiles.reduce((s, t) => s + t.w * t.h, 0)) / (atlasPx * atlasPx)) / 10;
    report.packing = {
      unscaled: { areaPct: area(baseTile), auxSide12: largestAux(baseTile, 12, gap, atlasPx), auxSide30: largestAux(baseTile, 30, gap, atlasPx) },
      scaledFull: { areaPct: area(scaledTiles(1)), tiles: scaledTiles(1), coresFit: packSet(scaledTiles(1), 0, 0, gap, atlasPx).core, largestLambdaCoresFit: Math.round(lambdaFits * 1000) / 1000, layout: packSet(scaledTiles(1), 0, 0, gap, atlasPx).layout },
      tolerance,
      scaledAux12: lambdaAux(12),
      scaledAux30: lambdaAux(30),
      kFull: kFull.map((k) => Math.round(k * 1000) / 1000),
      auxMinSide: Math.floor(0.07 * atlasPx),
    };

    // Tiles at the lambda that carries 12 aux views, rendered as sub-windows of the scaled square.
    const scaledSquare = baseSquare.map((n, i) => Math.round(n * shrink(Math.max(tFit, 0))[i]!));
    report.views = [];
    const fullScaled: Uint8Array[] = [];
    cores.forEach((record, i) => {
      const N = scaledSquare[i]!;
      const grey = renderView(renderer, model.geometry, record, full, N, N, 'grey');
      fullScaled.push(grey);
      const b = silhouetteBounds(grey, N);
      const g = grown(N);
      const x0 = Math.max(0, b.minX - g);
      const y0 = Math.max(0, b.minY - g);
      const x1 = Math.min(N, b.maxX + 1 + g);
      const y1 = Math.min(N, b.maxY + 1 + g);
      const w = x1 - x0;
      const h = y1 - y0;
      const sub = renderView(renderer, model.geometry, record, { x: x0 / N, y: y0 / N, w: w / N, h: h / N }, w, h, 'grey');
      const crop = new Uint8Array(w * h * 4);
      const padded = new Uint8Array(N * N * 4);
      for (let p = 0; p < N * N; p += 1) padded.set([BACKGROUND, BACKGROUND, BACKGROUND, 255], p * 4);
      for (let row = 0; row < h; row += 1) {
        crop.set(grey.subarray(((y0 + row) * N + x0) * 4, ((y0 + row) * N + x0 + w) * 4), row * w * 4);
        padded.set(sub.subarray(row * w * 4, (row + 1) * w * 4), ((y0 + row) * N + x0) * 4);
      }
      report.views!.push({
        view: VIEW_NAMES[i]!,
        squarePx: baseSquare[i]!,
        scaledSquarePx: N,
        k: Math.round((N / baseSquare[i]!) * 1000) / 1000,
        tile: baseTile[i]!,
        scaledTile: { w, h },
        subWindowVsCrop: diffStats(sub, crop, null),
        padBackVsFull: diffStats(padded, grey, null),
      });
    });

    // Round trip. The engine takes one atlas image, so both variants are emulated as a 3 x 2 grid of padded squares (cell = the
    // largest square) in a larger virtual atlas; the view is compared with the pattern on the weight-scale grid in both cases.
    const roundTrips: NonNullable<ScaleUpReport['roundTrips']> = [];
    const variants: [string, number[]][] = [['weight-scale', baseSquare], ['scaled-up', scaledSquare]];
    for (const [variant, squares] of variants) {
      const cell = Math.max(...squares);
      const virtualPx = 3 * cell;
      for (const period of PATTERN_PERIODS) {
        const canvas = new OffscreenCanvas(virtualPx, virtualPx);
        const context = canvas.getContext('2d')!;
        context.fillStyle = `rgb(${BACKGROUND},${BACKGROUND},${BACKGROUND})`;
        context.fillRect(0, 0, virtualPx, virtualPx);
        const cameras = cores.map((record, i) => {
          const N = squares[i]!;
          const pixels = renderView(renderer, model.geometry, record, full, N, N, 'pattern', undefined, period);
          const x = (i % 3) * cell;
          const y = Math.floor(i / 3) * cell;
          context.putImageData(new ImageData(new Uint8ClampedArray(pixels), N, N), x, y);
          return { ...record, cropRect: { x: x / virtualPx, y: y / virtualPx, w: N / virtualPx, h: N / virtualPx }, trimRect: { x: 0, y: 0, w: 1, h: 1 }, imageIndex: 0 };
        });
        const bitmap = await createImageBitmap(canvas);
        const set: ProjectionSetRecord = {
          id: 'set-1',
          atlases: [{ canvas: { width: virtualPx, height: virtualPx }, kind: 'core', cameraIds: cameras.map((c) => c.id), squarePx: squares, layout: 'trimmed', shrinkShare: 0, droppedAuxIds: [] }],
          cameras,
          layerValues: createDefaultLayerValues(),
        };
        const evalPatterns = cores.map((record, i) => renderView(renderer, model.geometry, record, full, baseSquare[i]!, baseSquare[i]!, 'pattern', undefined, period));
        const masks = cores.map((record, i) => {
          const n = baseSquare[i]!;
          const facing = renderView(renderer, model.geometry, record, full, n, n, 'facing');
          const mask = erodedModelMask(facing, n, ERODE_PX);
          for (let p = 0; p < mask.length; p += 1) if (facing[p * 4]! < FACING_MIN * 255) mask[p] = 0;
          return mask;
        });
        for (const bakePx of bakeSizes) {
          const opened = await createSession(renderer, model, set, bitmap, [], {});
          if (!opened.ok) return { ...report, errorMessage: opened.error.message };
          const session = opened.value;
          const perView: number[] = [];
          for (let i = 0; i < 6; i += 1) {
            for (let j = 0; j < 6; j += 1) session.setLayerActive(j, j === i);
            const baked = await session.bake({ sizePx: bakePx });
            if (!baked.ok) return { ...report, errorMessage: baked.error.message };
            const n = baseSquare[i]!;
            const textured = renderView(renderer, model.geometry, cores[i]!, full, n, n, 'textured', { pixels: new Uint8Array(baked.value.pixels), sizePx: bakePx });
            const interior = diffStats(textured, evalPatterns[i]!, masks[i]!);
            perView.push(Math.round((interior.mean / Math.max(1e-6, contrastOf(evalPatterns[i]!, masks[i]!))) * 1000) / 1000);
          }
          session.dispose();
          roundTrips.push({ variant, period, bakePx, mean: Math.round((perView.reduce((s, v) => s + v, 0) / 6) * 1000) / 1000, perView });
        }
        bitmap.close();
      }
    }
    return { ...report, ok: true, roundTrips };
  } finally {
    renderer.dispose();
  }
}
