/**
 * Engine R56: the start image at another side, sampled bilinearly (texel centres, edges clamped). Row 0 stays v = 0. A transient copy: the caller
 * uses it for one bake and drops it. The same side returns the image itself (no copy).
 */
export function resampleStart(image: Uint8ClampedArray, fromPx: number, toPx: number): Uint8ClampedArray {
  if (fromPx === toPx) return image;
  const out = new Uint8ClampedArray(toPx * toPx * 4);
  const ratio = fromPx / toPx;
  const last = fromPx - 1;
  for (let y = 0; y < toPx; y += 1) {
    const fy = Math.min(Math.max((y + 0.5) * ratio - 0.5, 0), last);
    const y0 = Math.floor(fy);
    const y1 = Math.min(y0 + 1, last);
    const wy = fy - y0;
    for (let x = 0; x < toPx; x += 1) {
      const fx = Math.min(Math.max((x + 0.5) * ratio - 0.5, 0), last);
      const x0 = Math.floor(fx);
      const x1 = Math.min(x0 + 1, last);
      const wx = fx - x0;
      const a = (y0 * fromPx + x0) * 4;
      const b = (y0 * fromPx + x1) * 4;
      const c = (y1 * fromPx + x0) * 4;
      const d = (y1 * fromPx + x1) * 4;
      const at = (y * toPx + x) * 4;
      for (let k = 0; k < 4; k += 1) {
        const top = image[a + k]! * (1 - wx) + image[b + k]! * wx;
        const bottom = image[c + k]! * (1 - wx) + image[d + k]! * wx;
        out[at + k] = top * (1 - wy) + bottom * wy; // Uint8ClampedArray rounds
      }
    }
  }
  return out;
}
