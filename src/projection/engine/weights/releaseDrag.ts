// Engine R66: writes a released Layer drag into the brush maps, only inside the rectangles that can change. Every layer is drawn
// into the scratch buffer first, from the maps as they were, and copied in once all are done. The caller frees the scratch.
import { Vector3, type ShaderMaterial, type WebGLRenderer } from 'three';
import type { CoreResources } from '../reproject/buildCoreResources';
import { LAYER_PROJECTION_GLSL } from '../reproject/layerProjectionShader';
import { createLayerUniforms } from '../reproject/layerUniforms';
import { BACKGROUND_DEPTH } from '../reproject/reprojectParams';
import dragLevelGlsl from '../reproject/shaders/dragLevel.glsl?raw';
import gainWeightGlsl from '../reproject/shaders/gainWeight.glsl?raw';
import levelRuleGlsl from '../reproject/shaders/levelRule.glsl?raw';
import type { BrushMaps } from './brushMaps';
import { createBrushPassMaterial, renderBrushPass, type PixelRect } from './brushPass';
import type { DragSteps } from './levelRule';
import brushCopyFragment from './shaders/brushCopy.frag.glsl?raw';
import layerSurfaceGlsl from './shaders/layerSurface.glsl?raw';
import levelReleaseFragment from './shaders/levelRelease.frag.glsl?raw';

// A Layer drag that is not in the brush maps yet. The maps are relative to `baseValues`.
export interface OpenDrag {
  kind: 'steps' | 'offset'; // Add/Remove, or Equalize/Restore
  baseValues: number[];
  steps: DragSteps;
  dragged: boolean[];
}

// One layer's rectangle to rewrite.
export interface LayerRect {
  layer: number;
  rect: PixelRect;
}

const sixZeros = (): number[] => [0, 0, 0, 0, 0, 0];

// The two programs of a release, kept with the brush maps.
function releasePasses(brush: BrushMaps, core: CoreResources): { material: ShaderMaterial; copy: ShaderMaterial } {
  const material = brush.passMaterial('release', () =>
    createBrushPassMaterial(`${LAYER_PROJECTION_GLSL}\n${gainWeightGlsl}\n${levelRuleGlsl}\n${dragLevelGlsl}\n${layerSurfaceGlsl}\n${levelReleaseFragment}`, {
      ...createLayerUniforms(core),
      uBrush: { value: brush.texture },
      uBackground: { value: BACKGROUND_DEPTH },
      uLayer: { value: 0 },
      uLayerValue: { value: sixZeros() },
      uBaseValue: { value: sixZeros() },
      uDragSteps: { value: new Vector3() },
      uDragKind: { value: 0 },
      uDragged: { value: sixZeros() },
    }),
  );
  const copy = brush.passMaterial('copy', () => createBrushPassMaterial(brushCopyFragment, { uSource: { value: null }, uLayer: { value: 0 }, uChannel: { value: 0 } }));
  return { material, copy };
}

// Engine R68: compiles the release's programs ahead of the first release, which would otherwise wait for them. One pixel of
// each is drawn into the scratch buffer, which is freed again; the maps are not written.
export function warmReleaseDrag(renderer: WebGLRenderer, brush: BrushMaps, core: CoreResources): void {
  const pixel = { x0: 0, y0: 0, x1: 1, y1: 1 };
  const scratch = brush.acquireScratch();
  try {
    const { material, copy } = releasePasses(brush, core);
    renderBrushPass(renderer, scratch, 0, pixel, material);
    copy.uniforms.uSource!.value = brush.texture;
    renderBrushPass(renderer, scratch, 0, pixel, copy);
  } finally {
    brush.releaseScratch();
  }
}

export function releaseDrag(renderer: WebGLRenderer, brush: BrushMaps, core: CoreResources, drag: OpenDrag, values: number[], rects: LayerRect[]): void {
  const scratch = brush.acquireScratch();
  const { material, copy } = releasePasses(brush, core);
  const uniforms = material.uniforms;
  uniforms.uLayerValue!.value = [...values];
  uniforms.uBaseValue!.value = [...drag.baseValues];
  (uniforms.uDragSteps!.value as Vector3).set(drag.steps.shift, drag.steps.floor, drag.steps.ceiling);
  uniforms.uDragKind!.value = drag.kind === 'steps' ? 1 : 2;
  uniforms.uDragged!.value = drag.dragged.map((flag) => (flag ? 1 : 0));
  for (const { layer, rect } of rects) {
    uniforms.uLayer!.value = layer;
    renderBrushPass(renderer, scratch, layer, rect, material);
  }
  copy.uniforms.uSource!.value = scratch.texture;
  copy.uniforms.uChannel!.value = 0;
  for (const { layer, rect } of rects) {
    copy.uniforms.uLayer!.value = layer;
    renderBrushPass(renderer, brush.target, layer, rect, copy);
  }
}
