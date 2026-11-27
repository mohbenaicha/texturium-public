import { Color, type WebGLRenderer } from 'three';

// Runs `draw` and puts back the caller's render target, clear colour, clear alpha and autoClear, also when `draw` throws.
// It only saves and restores: each pass keeps its own set-up. `draw` must be synchronous, since the state is restored as soon
// as it returns.
export function keepRendererState<T>(renderer: WebGLRenderer, draw: () => T): T {
  const target = renderer.getRenderTarget();
  const clearColor = renderer.getClearColor(new Color());
  const clearAlpha = renderer.getClearAlpha();
  const autoClear = renderer.autoClear;
  try {
    return draw();
  } finally {
    renderer.setRenderTarget(target);
    renderer.setClearColor(clearColor, clearAlpha);
    renderer.autoClear = autoClear;
  }
}
