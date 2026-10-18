import { ShaderMaterial, type BufferGeometry, type WebGLRenderer } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import type { RigCameraRecord } from '../rig/rigTypes';
import type { CoreResources } from './buildCoreResources';
import { renderViewCoverage } from './renderViewCoverage';
import debugProjectionFragment from './shaders/debugProjection.frag.glsl?raw';
import liveBlendVertex from './shaders/liveBlend.vert.glsl?raw';

// What the viewport applies to the model while debug projection is on (R32).
export interface DebugProjection {
  material: ShaderMaterial; // white = reached by a core or aux camera, black = not, unlit
  sizePx: number;
  dispose(): void;
}

const LEDGER_NAME = 'debug coverage';

// R32: the cameras' reach in UV space, one aux camera at a time (one depth map and one reach map alive at once), kept as a
// single 8-bit texture that the returned material samples. dispose() frees the texture and is safe to call twice.
export function buildDebugProjection(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  core: CoreResources,
  auxCameras: RigCameraRecord[],
  sizePx: number,
  ledger: AllocationLedger,
  hooks: ProgressHooks = {},
): Result<DebugProjection> {
  const coverage = renderViewCoverage(renderer, geometry, core, auxCameras, sizePx, ledger, { ledgerName: LEDGER_NAME, format: 'R8' }, hooks);
  if (!coverage.ok) return coverage;
  const material = new ShaderMaterial({
    vertexShader: liveBlendVertex,
    fragmentShader: debugProjectionFragment,
    uniforms: { uCoverage: { value: coverage.value.target.texture } },
  });
  return {
    ok: true,
    value: {
      material,
      sizePx,
      dispose() {
        material.dispose();
        coverage.value.dispose();
      },
    },
  };
}
