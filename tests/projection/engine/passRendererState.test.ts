// @vitest-environment jsdom
import { BufferAttribute, BufferGeometry, DataArrayTexture, Scene, ShaderMaterial, Texture, Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AllocationLedger } from '../../../src/projection/engine/budget/allocationLedger';
import { measureTrimRects } from '../../../src/projection/engine/capture/measureTrimRects';
import { renderGreySnapshots } from '../../../src/projection/engine/capture/renderGreySnapshots';
import { accumulateAuxBase } from '../../../src/projection/engine/reproject/accumulateAuxBase';
import { bakeTexture } from '../../../src/projection/engine/reproject/bakeTexture';
import { buildDepthMaps } from '../../../src/projection/engine/reproject/buildDepthMaps';
import type { CoreResources } from '../../../src/projection/engine/reproject/buildCoreResources';
import { dilateIslandBorders } from '../../../src/projection/engine/reproject/dilateIslandBorders';
import { sourceFromBitmap } from '../../../src/projection/engine/reproject/imageSource';
import { measureOverlap } from '../../../src/projection/engine/reproject/measureOverlap';
import { renderLayerWeightShare } from '../../../src/projection/engine/reproject/renderLayerWeightShare';
import { renderViewCoverage } from '../../../src/projection/engine/reproject/renderViewCoverage';
import { renderTriangleIds } from '../../../src/projection/engine/rig/renderTriangleIds';
import type { CandidateCamera } from '../../../src/projection/engine/rig/rigTypes';
import { createAtlasRecord } from '../../support/atlasFixture';
import { createCameraRecord } from '../../support/fakeRenderer';
import { CALLER_STATE, createRecordingRenderer, type RecordingRenderer, type RecordingRendererOptions } from './recordingRenderer';

// Pins, for every pass of the P3-4 list, that the caller's target, clear colour, clear alpha and autoClear are back when the pass
// ends (also when a render throws), and the order of the renderer calls it makes.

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

const candidate = (): CandidateCamera => ({
  name: 'front',
  role: 'core',
  azimuthDeg: 0,
  elevationDeg: 0,
  position: new Vector3(0, 0, 3),
  target: new Vector3(),
  direction: new Vector3(0, 0, 1),
  right: new Vector3(1, 0, 0),
  up: new Vector3(0, 1, 0),
  half: 1,
  near: 1,
  far: 5,
});

const auxCamera = { ...createCameraRecord('camera-6', 'aux'), cropRect: { x: 0, y: 0, w: 0.5, h: 0.5 }, trimRect: { x: 0, y: 0, w: 1, h: 1 }, imageIndex: 0 };
const atlases = [createAtlasRecord([32, 32, 32, 32, 32, 32, 32], 64)];
const wholeSquare = { x: 0, y: 0, w: 1, h: 1 };

beforeEach(() => {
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
  vi.stubGlobal('createImageBitmap', vi.fn(() => Promise.resolve({ width: 4, height: 4, close: vi.fn() })));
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
});

interface PassCase {
  name: string; // starts with the requirement the pass implements
  run: (recorder: RecordingRenderer) => unknown;
  calls: string[];
  fill?: number;
}

const depthCalls = (target: string, back: string): string[] => [
  `target ${target}`,
  'clearColor #ffffff 1',
  'clear',
  'render autoClear=AUTO',
  'read',
  `target ${back}`,
];

const CASES: PassCase[] = [
  {
    name: 'engine R14 buildDepthMaps',
    run: ({ renderer }) => buildDepthMaps(renderer, geometry(), [createCameraRecord('core-0')], 4, new AllocationLedger()),
    calls: [...depthCalls('pass1', 'caller'), 'clearColor #123456 0.25'],
  },
  {
    name: 'engine R33 renderViewCoverage',
    run: ({ renderer }) => renderViewCoverage(renderer, geometry(), core(), [createCameraRecord('aux-0', 'aux')], 4, new AllocationLedger(), { ledgerName: 'coverage', format: 'R8' }),
    calls: [
      'clearColor #000000 0',
      'target pass1',
      'clear',
      'render autoClear=false',
      'target pass2',
      'clearColor #ffffff 1',
      'clear',
      'render autoClear=false',
      'read',
      'target pass1',
      'clearColor #000000 0',
      'target pass1',
      'render autoClear=false',
      'target caller',
      'clearColor #123456 0.25',
    ],
  },
  {
    name: 'engine R30 bakeTexture and its dilation',
    run: ({ renderer }) => bakeTexture(renderer, geometry(), core(), new Texture(), [0.5, 0.5, 0.5, 0.5, 0.5, 0.5], 1024, new AllocationLedger()),
    calls: [
      'clearColor #000000 0',
      'target pass1',
      'clear',
      'render autoClear=false',
      'read',
      'target caller',
      'clearColor #123456 0.25',
      'target pass2',
      'render autoClear=AUTO',
      'read',
      'target caller',
      'clearColor #123456 0.25',
    ],
  },
  {
    name: 'engine R30 dilateIslandBorders',
    run: ({ renderer }) => dilateIslandBorders(renderer, new Uint8ClampedArray(4 * 4 * 4), 4, new AllocationLedger()),
    calls: ['target pass1', 'render autoClear=AUTO', 'read', 'target caller', 'clearColor #123456 0.25'],
  },
  {
    name: 'engine R43 measureOverlap',
    run: ({ renderer }) => measureOverlap(renderer, geometry(), core(), new AllocationLedger()),
    calls: [
      'clearColor #000000 0',
      'target pass1',
      'clear',
      'render autoClear=AUTO',
      'read',
      'clear',
      'render autoClear=AUTO',
      'read',
      'target caller',
      'clearColor #123456 0.25',
    ],
  },
  {
    name: 'engine R54 renderLayerWeightShare',
    run: ({ renderer }) => renderLayerWeightShare(renderer, geometry(), new ShaderMaterial({ uniforms: { uShareLayer: { value: 0 } } }), createCameraRecord('core-0'), 0, 4, new AllocationLedger()),
    calls: ['target pass1', 'clearColor #000000 1', 'clear', 'render autoClear=AUTO', 'read', 'target caller', 'clearColor #123456 0.25'],
  },
  {
    name: 'engine R6 renderTriangleIds',
    run: ({ renderer }) => renderTriangleIds(renderer, geometry(), [candidate(), candidate()], 4),
    calls: [
      'target pass1',
      'clearColor #000000 0',
      'clear',
      'render autoClear=false',
      'read',
      'target pass1',
      'clearColor #000000 0',
      'clear',
      'render autoClear=false',
      'read',
      'target caller',
      'clearColor #123456 0.25',
    ],
  },
  {
    name: 'engine R4 measureTrimRects',
    fill: 255,
    run: ({ renderer }) => measureTrimRects(renderer, geometry(), [createCameraRecord('core-0')]),
    calls: ['target pass1', 'clearColor #000000 0', 'clear', 'render autoClear=false', 'read', 'target caller', 'clearColor #123456 0.25'],
  },
  {
    name: 'engine R10 renderGreySnapshots',
    run: ({ renderer, calls }) =>
      renderGreySnapshots(renderer, geometry(), [createCameraRecord('core-0')], [{ cameraIndex: 0, content: { x: 0, y: 0, w: 4, h: 4 }, cropRect: wholeSquare, trimRect: wholeSquare, window: wholeSquare, squarePx: 4 }], 4, {}, {
        style: {
          kind: 'look',
          look: {
            scene: new Scene(),
            enter: () => {
              calls.push('look entered');
              return () => void calls.push('look left');
            },
          },
        },
      }),
    calls: [
      'look entered',
      'target pass1',
      'clearColor #303030 1',
      'clear',
      'target pass1',
      'render autoClear=false',
      'read',
      'look left',
      'target caller',
      'clearColor #123456 0.25',
    ],
  },
  {
    name: 'engine R16 accumulateAuxBase',
    run: ({ renderer }) => accumulateAuxBase(renderer, geometry(), core(), [auxCamera], atlases, sourceFromBitmap({ width: 64, height: 64 } as ImageBitmap), new AllocationLedger(), { sizePx: 16 }),
    calls: [
      'clearColor #000000 0',
      'target pass1',
      'clear',
      'target pass2',
      'clear',
      'render autoClear=false',
      'read',
      'target pass3',
      'clearColor #ffffff 1',
      'clear',
      'render autoClear=false',
      'read',
      'target pass2',
      'clearColor #000000 0',
      'target pass2',
      'clear',
      'render autoClear=false',
      'read',
      'target caller',
      'clearColor #123456 0.25',
    ],
  },
];

// A pass that does not set autoClear itself draws with the caller's.
const withAutoClear = (calls: string[], autoClear: boolean): string[] => calls.map((call) => call.replace('AUTO', String(autoClear)));

async function runPass(pass: PassCase, options: RecordingRendererOptions): Promise<RecordingRenderer> {
  const recorder = createRecordingRenderer({ ...(pass.fill === undefined ? {} : { fill: pass.fill }), ...options });
  try {
    await pass.run(recorder);
  } catch (error) {
    if (!options.throwOnRender) throw error;
  }
  return recorder;
}

describe('a pass leaves the renderer state as it found it', () => {
  describe.each(CASES)('$name', (pass) => {
    it(`${pass.name} restores target, clear colour, clear alpha and autoClear after a normal run`, async () => {
      const recorder = await runPass(pass, {});
      expect(recorder.state()).toEqual(CALLER_STATE);
      expect(recorder.calls).toEqual(withAutoClear(pass.calls, false));
    });

    it(`${pass.name} restores a caller's autoClear that was on, and makes the same calls`, async () => {
      const recorder = await runPass(pass, { autoClear: true });
      expect(recorder.state()).toEqual({ ...CALLER_STATE, autoClear: true });
      expect(recorder.calls).toEqual(withAutoClear(pass.calls, true));
    });

    it(`${pass.name} restores them when a render throws`, async () => {
      const recorder = await runPass(pass, { throwOnRender: true });
      expect(recorder.calls.some((call) => call.startsWith('render'))).toBe(true);
      expect(recorder.state()).toEqual(CALLER_STATE);
    });
  });
});
