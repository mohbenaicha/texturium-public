import { AddEquation, CustomBlending, DoubleSide, NoBlending, OneFactor, ShaderMaterial, type IUniform } from 'three';
import auxViewVertex from './shaders/auxView.vert.glsl?raw';
import layerProjectionGlsl from './shaders/layerProjection.glsl?raw';

// UV-space draw state shared by every pass that flattens the mesh into its UV square: no depth, every triangle both ways round.
const UV_PASS = { side: DoubleSide, depthTest: false, depthWrite: false } as const;

// A material that draws the mesh into UV space with layerProjection.glsl available to the fragment shader. `additive`
// adds each fragment into the target (accumulation); otherwise fragments replace what is there.
export function createUvMaterial(fragmentShader: string, uniforms: Record<string, IUniform>, additive: boolean): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: auxViewVertex,
    fragmentShader: `${layerProjectionGlsl}\n${fragmentShader}`,
    uniforms,
    ...UV_PASS,
    ...(additive
      ? {
          blending: CustomBlending,
          blendEquation: AddEquation,
          blendSrc: OneFactor,
          blendDst: OneFactor,
          blendEquationAlpha: AddEquation,
          blendSrcAlpha: OneFactor,
          blendDstAlpha: OneFactor,
        }
      : { blending: NoBlending }),
  });
}
