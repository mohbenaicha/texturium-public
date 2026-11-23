import type { BufferGeometry, IUniform, ShaderMaterial, WebGLRenderer } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import type { AtlasRecord, CameraRecord } from '../capture/captureTypes';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import { accumulateAuxBase, type AuxBaseResources } from '../reproject/accumulateAuxBase';
import { buildCoreResources, type CoreResources } from '../reproject/buildCoreResources';
import type { ImageSource } from '../reproject/imageSource';
import type { PaletteColours } from '../reproject/paletteSnap';
import { createLiveBlendMaterial } from '../reproject/liveBlendMaterial';
import { measureOverlap } from '../reproject/measureOverlap';
import { createBrushMaps, type BrushMaps } from '../weights/brushMaps';
import type { OverlapTable } from '../weights/overlapTable';
import type { BrushTileRecord } from './sessionTypes';

// The resident GPU set of one projection set (R35): core atlas, depth and reach maps, brush maps, aux base. The overlap table
// is a small CPU table, measured once and kept across rebuilds.
export interface SessionGpu {
  core: CoreResources;
  brush: BrushMaps;
  aux: AuxBaseResources;
  overlap: OverlapTable;
  dispose(): void;
}

interface SessionGpuInputs {
  geometry: BufferGeometry;
  cameras: CameraRecord[]; // core 0-5 in layer order, then aux
  images: ImageSource;
  atlases: AtlasRecord[];
  brushTiles: BrushTileRecord[];
  palette?: ReadonlyArray<PaletteColours>; // a mask set's colours (policy upload 'palette-snap'); absent for an albedo set
  overlap?: OverlapTable; // given on a rebuild: the table does not depend on layer values or the GPU
  cutCos: IUniform<number>; // R55: the session's max-angle uniform, shared by every material made from the core resources
}

// Entry-time chain (architecture: ENTER SET): core resources, brush maps with the stored tiles written in, overlap table, aux
// base. Everything made so far is released if a later step fails. Used by createSession and by rebuild.
export async function buildSessionGpu(renderer: WebGLRenderer, inputs: SessionGpuInputs, ledger: AllocationLedger, hooks: ProgressHooks = {}): Promise<Result<SessionGpu>> {
  const core = await buildCoreResources(renderer, inputs.geometry, inputs.cameras, inputs.images, inputs.atlases, ledger, hooks, inputs.palette, inputs.cutCos);
  if (!core.ok) return core;

  const brush = createBrushMaps(renderer, core.value.mapSizePx, ledger);
  if (!brush.ok) {
    core.value.dispose();
    return brush;
  }
  try {
    for (const tile of inputs.brushTiles) brush.value.writeTile({ layer: tile.layerIndex, tx: tile.tx, ty: tile.ty }, tile.halfFloats);

    let overlap = inputs.overlap;
    if (!overlap) {
      const measured = measureOverlap(renderer, inputs.geometry, core.value, ledger, hooks);
      if (!measured.ok) {
        brush.value.dispose();
        core.value.dispose();
        return measured;
      }
      overlap = measured.value;
    }

    const aux = await accumulateAuxBase(renderer, inputs.geometry, core.value, inputs.cameras.slice(6), inputs.atlases, inputs.images, ledger, {}, hooks);
    if (!aux.ok) {
      brush.value.dispose();
      core.value.dispose();
      return aux;
    }    return {
      ok: true,
      value: {
        core: core.value,
        brush: brush.value,
        aux: aux.value,
        overlap,
        dispose() {
          aux.value.dispose();
          brush.value.dispose();
          core.value.dispose();
        },
      },
    };
  } catch (error) {
    // A step threw (a failed upload, a lost context): release what was made so far.
    brush.value.dispose();
    core.value.dispose();
    return { ok: false, error: { code: 'internal', message: 'The projection resources could not be built.', detail: error instanceof Error ? error.message : String(error) } };
  }
}

// The live material for a GPU set. On a rebuild the existing material is kept (the viewport holds it) and only the values of
// its uniforms are replaced by the new textures.
export function createOrRefreshLiveMaterial(gpu: SessionGpu, existing?: ShaderMaterial, blend: 'soft' | 'hard' = 'soft'): ShaderMaterial {
  const fresh = createLiveBlendMaterial(gpu.core, gpu.aux.target.texture, { brush: gpu.brush, blend });
  if (!existing) return fresh;
  for (const [name, uniform] of Object.entries(fresh.uniforms)) {
    if (name === 'uLayerValue' || name === 'uUnderlay' || name === 'uMaskOpacity' || name.startsWith('uExisting')) continue; // the layer values, the underlay and the existing view live in the session, not the GPU set
    if (existing.uniforms[name]) existing.uniforms[name]!.value = uniform.value;
    else existing.uniforms[name] = uniform;
  }
  fresh.dispose();
  return existing;
}
