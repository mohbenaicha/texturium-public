// @vitest-environment jsdom
import { BufferAttribute, BufferGeometry, DataArrayTexture, DataTexture, FloatType, Material, Texture, WebGLRenderTarget } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import type { CameraRecord } from '../../../../src/projection/engine/capture/captureTypes';
import { accumulateAuxBase } from '../../../../src/projection/engine/reproject/accumulateAuxBase';
import type { CoreResources } from '../../../../src/projection/engine/reproject/buildCoreResources';
import { computeCoverageMask } from '../../../../src/projection/engine/reproject/coverageMask';
import { sourceFromBitmap } from '../../../../src/projection/engine/reproject/imageSource';
import { createAtlasRecord } from '../../../support/atlasFixture';
import { createCameraRecord, createFakeRenderer } from '../../../support/fakeRenderer';

// Pins the order in which the passes that go aux view by aux view record and free their allocations (engine R16, R33, R36):
// every ledger track and untrack by name, and every GPU object disposed, in one log.

const reach = vi.hoisted(() => ({ fail: false }));
vi.mock('../../../../src/projection/engine/reproject/buildReachMaps', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../src/projection/engine/reproject/buildReachMaps')>();
  return {
    buildReachMaps: (...args: Parameters<typeof real.buildReachMaps>) => {
      if (reach.fail) throw new Error('no reach map');
      return real.buildReachMaps(...args);
    },
  };
});

const log: string[] = [];

class LoggingLedger extends AllocationLedger {
  override track(...args: Parameters<AllocationLedger['track']>): void {
    log.push(`track ${args[0]}`);
    super.track(...args);
  }

  override untrack(name: string): boolean {
    log.push(`untrack ${name}`);
    return super.untrack(name);
  }
}

function geometry(): BufferGeometry {
  const result = new BufferGeometry();
  result.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  result.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  result.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1]), 2));
  return result;
}

const core = (): CoreResources => ({
  coreAtlas: new DataArrayTexture(),
  depth: new DataArrayTexture(),
  reach: new DataArrayTexture(),
  mapSizePx: 8,
  colorSizePx: 8,
  cameras: Array.from({ length: 6 }, (_, i) => createCameraRecord(`core-${i}`)),
  dispose: () => undefined,
});

const aux = (index: number): CameraRecord => ({ ...createCameraRecord(`camera-${6 + index}`, 'aux'), cropRect: { x: 0, y: 0, w: 0.5, h: 0.5 }, trimRect: { x: 0, y: 0, w: 1, h: 1 }, imageIndex: 0 });
const atlases = [createAtlasRecord([32, 32, 32, 32, 32, 32, 32, 32], 64)];
const source = sourceFromBitmap({ width: 64, height: 64 } as ImageBitmap);

const textureName = (texture: Texture): string => {
  if (texture instanceof DataArrayTexture) return texture.type === FloatType ? 'depth array' : 'reach array';
  return texture instanceof DataTexture ? 'tile' : 'texture';
};

beforeEach(() => {
  log.length = 0;
  reach.fail = false;
  vi.spyOn(Texture.prototype, 'dispose').mockImplementation(function (this: Texture) {
    log.push(`dispose ${textureName(this)}`);
  });
  vi.spyOn(Material.prototype, 'dispose').mockImplementation(() => void log.push('dispose material'));
  vi.spyOn(WebGLRenderTarget.prototype, 'dispose').mockImplementation(() => void log.push('dispose target'));
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number,
      ) {}
    },
  );
  vi.stubGlobal('createImageBitmap', vi.fn(() => Promise.resolve({ width: 16, height: 16, close: vi.fn() })));
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return { fillRect: () => undefined, drawImage: () => undefined, getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) };
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// The depth pass makes and frees its own render target around the depth array it keeps.
const depthPass = (depthName: string): string[] => [
  'track depth render target (transient)',
  'track depth render buffer (transient)',
  'dispose target',
  'dispose material',
  'untrack depth render target (transient)',
  'untrack depth render buffer (transient)',
  `track ${depthName}`,
];

const auxBaseView = [
  ...depthPass('aux depth (transient)'),
  'track aux reach (transient)',
  'track aux tile (transient)',
  'dispose depth array',
  'dispose reach array',
  'dispose tile',
  'dispose material',
  'dispose material',
  'untrack aux tile (transient)',
  'untrack aux depth (transient)',
  'untrack aux reach (transient)',
];

const coverageView = [
  ...depthPass('coverage view depth (transient)'),
  'track coverage view reach (transient)',
  'dispose depth array',
  'dispose reach array',
  'dispose material',
  'untrack coverage view depth (transient)',
  'untrack coverage view reach (transient)',
];

describe('accumulateAuxBase allocations', () => {
  const run = () => accumulateAuxBase(createFakeRenderer().renderer, geometry(), core(), [aux(0), aux(1)], atlases, source, new LoggingLedger(), { sizePx: 16 });

  it('engine R16 records and frees the two aux views one after the other, in a fixed order', async () => {
    const result = await run();
    expect(result.ok).toBe(true);
    expect(log).toEqual([
      'track aux base',
      'track aux flags (transient)',
      'dispose material',
      ...auxBaseView,
      ...auxBaseView,
      'dispose target',
      'untrack aux flags (transient)',
    ]);
  });

  it('engine R16 R36 a failing reach map frees the depth array of that view and everything made before it', async () => {
    reach.fail = true;
    const result = await run();
    expect(!result.ok && result.error.code).toBe('internal');
    expect(log).toEqual([
      'track aux base',
      'track aux flags (transient)',
      'dispose material',
      ...depthPass('aux depth (transient)'),
      'dispose depth array',
      'untrack aux tile (transient)',
      'untrack aux depth (transient)',
      'untrack aux reach (transient)',
      'dispose target',
      'untrack aux flags (transient)',
      'dispose target',
      'untrack aux base',
    ]);
  });
});

describe('computeCoverageMask allocations', () => {
  const run = () => computeCoverageMask(createFakeRenderer().renderer, geometry(), core(), [aux(0), aux(1)], 16, new LoggingLedger());

  it('engine R33 records and frees the two aux views one after the other, in a fixed order', async () => {
    const result = await run();
    expect(result.ok).toBe(true);
    expect(log).toEqual([
      'track coverage mask (transient)',
      'dispose material',
      ...coverageView,
      ...coverageView,
      'dispose target',
      'untrack coverage mask (transient)',
    ]);
  });

  it('engine R33 R36 a failing reach map frees the depth array of that view and the coverage target', async () => {
    reach.fail = true;
    const result = await run();
    expect(!result.ok && result.error.code).toBe('internal');
    expect(log).toEqual([
      'track coverage mask (transient)',
      'dispose material',
      ...depthPass('coverage view depth (transient)'),
      'dispose depth array',
      'untrack coverage view depth (transient)',
      'untrack coverage view reach (transient)',
      'dispose target',
      'untrack coverage mask (transient)',
    ]);
  });
});
