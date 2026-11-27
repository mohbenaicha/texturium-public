import { NearestFilter, RGBAFormat, RedFormat, UnsignedByteType, WebGLRenderTarget, type BufferGeometry, type IUniform, type WebGLRenderer } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import type { EngineError, Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import type { RigCameraRecord } from '../rig/rigTypes';
import type { CoreResources } from './buildCoreResources';
import { createAuxViewInputs } from './createAuxViewInputs';
import { createUvStage } from './createUvStage';
import { keepRendererState } from './keepRendererState';
import { createLayerUniforms } from './layerUniforms';
import auxViewFragment from './shaders/auxView.frag.glsl?raw';
import coreCoverageFragment from './shaders/coreCoverage.frag.glsl?raw';
import { createUvMaterial } from './uvPassMaterial';

// UV-space coverage: red = 1 where any camera can see the texel's surface point.
interface ViewCoverage {
  target: WebGLRenderTarget;
  sizePx: number;
  dispose(): void;
}

interface ViewCoverageOptions {
  ledgerName: string; // the entry that holds the coverage target
  format: 'R8' | 'RGBA8'; // R8 when the target is only sampled, RGBA8 when it is read back
}

const MAP_LEDGER_NAMES = { depth: 'coverage view depth (transient)', reach: 'coverage view reach (transient)' };
const VIEW_LEDGER_NAMES = [MAP_LEDGER_NAMES.depth, MAP_LEDGER_NAMES.reach];

const aborted: Result<never> = { ok: false, error: { code: 'aborted', message: 'The coverage pass was cancelled.' } };

function failedWith(error: unknown): Result<never> {
  const detail = error instanceof Error ? error.message : String(error);
  return { ok: false, error: { code: 'internal', message: 'The coverage could not be computed.', detail } satisfies EngineError };
}

// R32, R33: texels any core or aux camera can see, by the same visibility and cutoff rule as the blend (layerSees). The six
// core layers go in one pass from their resident maps; aux cameras go one at a time, each with its own depth and reach map
// that are freed before the next, so the extra memory is the target plus one depth map and one reach map.
export function renderViewCoverage(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  core: CoreResources,
  auxCameras: RigCameraRecord[],
  sizePx: number,
  ledger: AllocationLedger,
  options: ViewCoverageOptions,
  hooks: ProgressHooks = {},
): Result<ViewCoverage> {
  if (renderer.getContext().isContextLost()) {
    return { ok: false, error: { code: 'context-lost', message: 'The graphics context was lost.' } };
  }
  if (hooks.signal?.aborted) return aborted;

  const target = new WebGLRenderTarget(sizePx, sizePx, {
    format: options.format === 'R8' ? RedFormat : RGBAFormat,
    type: UnsignedByteType,
    depthBuffer: false,
    generateMipmaps: false,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });
  ledger.track(options.ledgerName, { width: sizePx, height: sizePx, format: options.format });

  const stage = createUvStage(geometry);

  let failure: Result<never> | undefined;
  try {
    keepRendererState(renderer, () => {
      renderer.autoClear = false;
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(target);
      renderer.clear();

      const coreMaterial = createUvMaterial(coreCoverageFragment, createLayerUniforms(core), false);
      try {
        stage.draw(renderer, coreMaterial);
      } finally {
        coreMaterial.dispose();
      }

      for (let k = 0; k < auxCameras.length; k += 1) {
        if (hooks.signal?.aborted) {
          failure = aborted;
          break;
        }
        const record = auxCameras[k]!;
        const owned: { dispose(): void }[] = [];
        try {
          const inputs = createAuxViewInputs(renderer, geometry, record, core.mapSizePx, ledger, MAP_LEDGER_NAMES);
          if (!inputs.ok) {
            failure = inputs;
            break;
          }
          owned.push(inputs.value);
          const uniforms: Record<string, IUniform> = {
            ...inputs.value.uniforms,
            uAuxTile: { value: null },
            uTileSize: { value: 1 },
            uAuxWeight: { value: 0 },
            uFlagOnly: { value: 1 },
          };
          const material = createUvMaterial(auxViewFragment, uniforms, false);
          owned.push(material);
          renderer.setRenderTarget(target); // buildDepthMaps restores the previous target, which is this one
          stage.draw(renderer, material);
        } finally {
          for (const resource of owned) resource.dispose();
          for (const name of VIEW_LEDGER_NAMES) ledger.untrack(name);
        }
        hooks.onProgress?.({ phase: 'Computing coverage', fraction: (k + 1) / auxCameras.length });
      }
    });
  } catch (error) {
    failure = failedWith(error);
  }

  if (failure) {
    target.dispose();
    ledger.untrack(options.ledgerName);
    return failure;
  }
  return {
    ok: true,
    value: {
      target,
      sizePx,
      dispose() {
        target.dispose();
        ledger.untrack(options.ledgerName);
      },
    },
  };
}
