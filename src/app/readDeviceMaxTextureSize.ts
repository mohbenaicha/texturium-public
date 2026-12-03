const ASSUMED_MAX = 4096; // when no context can be opened to ask

/** Projects R18: the largest texture side this device can make, for pages that hold no renderer. */
export function readDeviceMaxTextureSize(): number {
  if (typeof OffscreenCanvas === 'undefined') return ASSUMED_MAX;
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
  if (gl === null) return ASSUMED_MAX;
  const max = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE));
  gl.getExtension('WEBGL_lose_context')?.loseContext(); // the context was only for the question
  return max > 0 ? max : ASSUMED_MAX;
}
