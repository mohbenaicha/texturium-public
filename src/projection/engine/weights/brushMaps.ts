import {
  DataTexture,
  DataUtils,
  FloatType,
  HalfFloatType,
  LinearFilter,
  NearestFilter,
  RedFormat,
  RGBAFormat,
  RGFormat,
  WebGLArrayRenderTarget,
  WebGLRenderTarget,
  type ShaderMaterial,
  type Texture,
  type WebGLRenderer,
} from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import type { Result } from '../errors';
import { assertContextAlive, readTargetInBands, type RectCopy } from './bandedPixelRead';
import { clearBrushLayer, createBrushPassMaterial, renderBrushPass, type PixelRect } from './brushPass';
import brushRectReadFragment from './shaders/brushRectRead.frag.glsl?raw';
import brushTileReadFragment from './shaders/brushTileRead.frag.glsl?raw';
import brushTileWriteFragment from './shaders/brushTileWrite.frag.glsl?raw';
import type { TileKey } from './undoStack';

export const BRUSH_TILE_PX = 64;
const NEUTRAL_GAIN = 1;
export const MIN_GAIN = 0;
export const MAX_GAIN = 2;

const LAYER_COUNT = 6;
const MAPS_NAME = 'brush maps';
const SCRATCH_NAME = 'brush scratch (transient)';
const COVERAGE_NAME = 'brush stroke coverage (transient)';
const TILE_BUFFER_NAME = 'brush tile buffer';
const RECT_READ_NAME = 'brush copy back (transient)';

// The brush gain b of the six core layers (R24): one R16F map per layer in the layer camera's image space, t x t each, all 1
// until painted. Tiles of 64x64 are the unit of undo and storage; tiles on the right and bottom edge hold neutral padding.
export interface BrushMaps {
  texture: Texture; // sampler2DArray, six layers, for the live blend
  target: WebGLArrayRenderTarget; // what stamps write into
  mapSizePx: number;
  readTile(key: TileKey): Uint16Array; // 64 x 64 half floats, row 0 is the bottom of the image
  // Engine R68: one layer's rectangle without stalling, as RGBA half floats (the value in red), rows from the bottom. The maps
  // are copied when this is called; the answer comes later, or at once for rows that cannot wait (R70).
  readRect(layer: number, rect: PixelRect): RectCopy;
  writeTile(key: TileKey, halfFloats: Uint16Array): void;
  writeRect(layer: number, rect: PixelRect, halfFloats: Uint16Array): void; // engine R68: one value per pixel, rows from the bottom
  clearLayer(layer: number): void; // R27: delete one layer's brush
  clearAll(): void;
  acquireScratch(): WebGLArrayRenderTarget; // the stamps' second buffer (new gain in red, new coverage in green), made on first use
  acquireCoverage(): WebGLArrayRenderTarget; // R53: the stroke coverage per layer pixel, 0 when made on first use; lives as long as the scratch
  releaseScratch(): void; // frees the scratch and the coverage: the next stroke starts at coverage 0
  // A pass material made on the first ask for `name` and kept until dispose: disposing a material after every stamp makes the GPU link its program again each time.
  passMaterial(name: string, make: () => ShaderMaterial): ShaderMaterial;
  dispose(): void;
}

// The 64x64 tiles a pixel rectangle touches, row by row. Pixels outside the map count for nothing.
export function listTilesInRect(mapSizePx: number, rect: PixelRect): { tx: number; ty: number }[] {
  const x0 = Math.max(0, rect.x0);
  const y0 = Math.max(0, rect.y0);
  const x1 = Math.min(mapSizePx, rect.x1);
  const y1 = Math.min(mapSizePx, rect.y1);
  if (x1 <= x0 || y1 <= y0) return [];
  const tiles: { tx: number; ty: number }[] = [];
  for (let ty = Math.floor(y0 / BRUSH_TILE_PX); ty <= Math.floor((y1 - 1) / BRUSH_TILE_PX); ty += 1) {
    for (let tx = Math.floor(x0 / BRUSH_TILE_PX); tx <= Math.floor((x1 - 1) / BRUSH_TILE_PX); tx += 1) tiles.push({ tx, ty });
  }
  return tiles;
}

function createGainTarget(sizePx: number, filter: typeof LinearFilter | typeof NearestFilter, format: typeof RedFormat | typeof RGFormat = RedFormat): WebGLArrayRenderTarget {
  const target = new WebGLArrayRenderTarget(sizePx, sizePx, LAYER_COUNT, { depthBuffer: false });
  // The array target makes its own texture and ignores the format options, so they are set on the texture.
  const { texture } = target;
  texture.format = format;
  texture.type = HalfFloatType;
  texture.minFilter = filter;
  texture.magFilter = filter;
  texture.generateMipmaps = false;
  return target;
}

// R24, R28, R35: makes the brush maps (every gain 1) and tracks them in the ledger.
export function createBrushMaps(renderer: WebGLRenderer, mapSizePx: number, ledger: AllocationLedger): Result<BrushMaps> {
  if (renderer.getContext().isContextLost()) return { ok: false, error: { code: 'context-lost', message: 'The graphics context was lost.' } };
  const target = createGainTarget(mapSizePx, LinearFilter);
  const tileTarget = new WebGLRenderTarget(BRUSH_TILE_PX, BRUSH_TILE_PX, { type: FloatType, format: RGBAFormat, depthBuffer: false, generateMipmaps: false, minFilter: NearestFilter, magFilter: NearestFilter });
  ledger.track(MAPS_NAME, { width: mapSizePx, height: mapSizePx, layers: LAYER_COUNT, format: 'R16F' });
  ledger.track(TILE_BUFFER_NAME, { width: BRUSH_TILE_PX, height: BRUSH_TILE_PX, format: 'RGBA32F' });
  const readMaterial = createBrushPassMaterial(brushTileReadFragment, {
    uBrush: { value: target.texture },
    uOrigin: { value: [0, 0] },
    uLayer: { value: 0 },
    uMapSize: { value: mapSizePx },
  });
  const writeMaterial = createBrushPassMaterial(brushTileWriteFragment, { uTile: { value: null }, uOrigin: { value: [0, 0] } });
  const rectMaterial = createBrushPassMaterial(brushRectReadFragment, { uBrush: { value: target.texture }, uOrigin: { value: [0, 0] }, uLayer: { value: 0 } });
  let rectReads = 0;
  let scratch: WebGLArrayRenderTarget | undefined;
  let coverage: WebGLArrayRenderTarget | undefined;
  const keptMaterials = new Map<string, ShaderMaterial>();

  // Uploads `halfFloats` (width x height, its first value at the rectangle's lower left) and writes the part inside `rect`.
  const upload = (layer: number, rect: PixelRect, halfFloats: Uint16Array, width: number, height: number): void => {
    const source = new DataTexture(halfFloats as Uint16Array<ArrayBuffer>, width, height, RedFormat, HalfFloatType);
    source.minFilter = NearestFilter;
    source.magFilter = NearestFilter;
    source.generateMipmaps = false;
    source.unpackAlignment = 2; // rows of an odd width do not end on a 4-byte boundary
    source.needsUpdate = true;
    writeMaterial.uniforms.uTile!.value = source;
    writeMaterial.uniforms.uOrigin!.value = [rect.x0, rect.y0];
    try {
      renderBrushPass(renderer, target, layer, rect, writeMaterial);
    } finally {
      source.dispose();
    }
  };

  const maps: BrushMaps = {
    texture: target.texture,
    target,
    mapSizePx,
    readTile({ layer, tx, ty }) {
      readMaterial.uniforms.uOrigin!.value = [tx * BRUSH_TILE_PX, ty * BRUSH_TILE_PX];
      readMaterial.uniforms.uLayer!.value = layer;
      renderBrushPass(renderer, tileTarget, 0, null, readMaterial);
      const floats = new Float32Array(BRUSH_TILE_PX * BRUSH_TILE_PX * 4);
      renderer.readRenderTargetPixels(tileTarget, 0, 0, BRUSH_TILE_PX, BRUSH_TILE_PX, floats);
      assertContextAlive(renderer.getContext());
      const halfFloats = new Uint16Array(BRUSH_TILE_PX * BRUSH_TILE_PX);
      for (let i = 0; i < halfFloats.length; i += 1) halfFloats[i] = DataUtils.toHalfFloat(floats[i * 4]!);
      return halfFloats;
    },
    readRect(layer, rect) {
      const width = rect.x1 - rect.x0;
      const height = rect.y1 - rect.y0;
      const name = `${RECT_READ_NAME} ${(rectReads += 1)}`;
      const copy = new WebGLRenderTarget(width, height, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false, generateMipmaps: false, minFilter: NearestFilter, magFilter: NearestFilter });
      ledger.track(name, { width, height, format: 'RGBA16F' });
      const release = (): void => {
        copy.dispose();
        ledger.untrack(name);
      };
      rectMaterial.uniforms.uOrigin!.value = [rect.x0, rect.y0];
      rectMaterial.uniforms.uLayer!.value = layer;
      renderBrushPass(renderer, copy, 0, null, rectMaterial);
      const reading = readTargetInBands(renderer, copy, width, height); // the pixels are in a buffer of their own now
      return { ...reading, arrived: reading.arrived.finally(release) };
    },
    writeTile({ layer, tx, ty }, halfFloats) {
      const x0 = tx * BRUSH_TILE_PX;
      const y0 = ty * BRUSH_TILE_PX;
      upload(layer, { x0, y0, x1: Math.min(mapSizePx, x0 + BRUSH_TILE_PX), y1: Math.min(mapSizePx, y0 + BRUSH_TILE_PX) }, halfFloats.slice(), BRUSH_TILE_PX, BRUSH_TILE_PX);
    },
    writeRect(layer, rect, halfFloats) {
      upload(layer, rect, halfFloats, rect.x1 - rect.x0, rect.y1 - rect.y0);
    },
    clearLayer(layer) {
      clearBrushLayer(renderer, target, layer, NEUTRAL_GAIN);
    },
    clearAll() {
      for (let layer = 0; layer < LAYER_COUNT; layer += 1) clearBrushLayer(renderer, target, layer, NEUTRAL_GAIN);
    },
    acquireScratch() {
      if (!scratch) {
        scratch = createGainTarget(mapSizePx, NearestFilter, RGFormat);
        ledger.track(SCRATCH_NAME, { width: mapSizePx, height: mapSizePx, layers: LAYER_COUNT, format: 'RG16F' });
      }
      return scratch;
    },
    acquireCoverage() {
      if (!coverage) {
        coverage = createGainTarget(mapSizePx, NearestFilter);
        for (let layer = 0; layer < LAYER_COUNT; layer += 1) clearBrushLayer(renderer, coverage, layer, 0);
        ledger.track(COVERAGE_NAME, { width: mapSizePx, height: mapSizePx, layers: LAYER_COUNT, format: 'R16F' });
      }
      return coverage;
    },
    releaseScratch() {
      if (coverage) {
        coverage.dispose();
        coverage = undefined;
        ledger.untrack(COVERAGE_NAME);
      }
      if (!scratch) return;
      scratch.dispose();
      scratch = undefined;
      ledger.untrack(SCRATCH_NAME);
    },
    passMaterial(name, make) {
      let material = keptMaterials.get(name);
      if (!material) {
        material = make();
        keptMaterials.set(name, material);
      }
      return material;
    },
    dispose() {
      maps.releaseScratch();
      target.dispose();
      tileTarget.dispose();
      readMaterial.dispose();
      writeMaterial.dispose();
      rectMaterial.dispose();
      keptMaterials.forEach((material) => material.dispose());
      keptMaterials.clear();
      for (const name of [MAPS_NAME, TILE_BUFFER_NAME]) ledger.untrack(name);
    },
  };
  maps.clearAll();
  return { ok: true, value: maps };
}
