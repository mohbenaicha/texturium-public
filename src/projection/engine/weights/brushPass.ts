import { Color, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, type IUniform, type WebGLRenderer, type WebGLRenderTarget } from 'three';

// A rectangle of map pixels, x1 and y1 excluded. Rows run in GL order: row 0 is the bottom of the image.
export interface PixelRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const FULL_SCREEN_VERTEX = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';

// A material for the brush passes: the given fragment shader on a full-screen quad, replacing what is in the target.
export function createBrushPassMaterial(fragmentShader: string, uniforms: Record<string, IUniform>): ShaderMaterial {
  return new ShaderMaterial({ vertexShader: FULL_SCREEN_VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending });
}

// Draws one full-screen quad with `material` into one layer of an array render target (layer 0 of a plain one), limited to
// `rect` (the whole layer when null). The renderer's own target is put back afterwards.
export function renderBrushPass(renderer: WebGLRenderer, target: WebGLRenderTarget, layer: number, rect: PixelRect | null, material: ShaderMaterial): void {
  const geometry = new PlaneGeometry(2, 2);
  const quad = new Mesh(geometry, material);
  quad.frustumCulled = false;
  const scene = new Scene();
  scene.add(quad);
  const previousTarget = renderer.getRenderTarget();
  const previousLayer = renderer.getActiveCubeFace();
  const previousMip = renderer.getActiveMipmapLevel();
  try {
    target.scissorTest = rect !== null;
    if (rect) target.scissor.set(rect.x0, rect.y0, rect.x1 - rect.x0, rect.y1 - rect.y0);
    renderer.setRenderTarget(target, layer);
    renderer.render(scene, new OrthographicCamera(-1, 1, 1, -1, 0, 1));
  } finally {
    target.scissorTest = false;
    renderer.setRenderTarget(previousTarget, previousLayer, previousMip);
    geometry.dispose();
  }
}

// Sets one layer of an array render target to a single red value.
export function clearBrushLayer(renderer: WebGLRenderer, target: WebGLRenderTarget, layer: number, value: number): void {
  const previousTarget = renderer.getRenderTarget();
  const previousLayer = renderer.getActiveCubeFace();
  const previousMip = renderer.getActiveMipmapLevel();
  const previousColor = renderer.getClearColor(new Color());
  const previousAlpha = renderer.getClearAlpha();
  try {
    renderer.setRenderTarget(target, layer);
    renderer.setClearColor(new Color(value, 0, 0), 1);
    renderer.clear();
  } finally {
    renderer.setClearColor(previousColor, previousAlpha);
    renderer.setRenderTarget(previousTarget, previousLayer, previousMip);
  }
}
