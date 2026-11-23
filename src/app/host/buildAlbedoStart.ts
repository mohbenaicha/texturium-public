import type { BufferGeometry } from 'three';

/** An RGBA picture: 4 bytes per pixel, row 0 is v = 0 (the top of a glTF picture). */
export interface StartImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface AlbedoStartInput {
  geometry: BufferGeometry; // the full model, hidden triangles included, with its UVs
  materialOfTriangle: Uint32Array; // the material (index into `images`) of each triangle
  images: ReadonlyArray<StartImage | null>; // the albedo in force on each material, or null when it has none
  sizePx: number;
  flatColours?: ReadonlyArray<readonly [number, number, number]>; // per material: what a material with no image shows (mask-mode R14: its flat roughness or metalness); default opaque black
}

const EDGE_SLACK = 1e-9; // a texel centre on a triangle's edge counts as inside it
const BLACK = [0, 0, 0, 255] as const;

/** Bilinear sample of `image` at texel-centre coordinates (u, v in 0..1), edges clamped, written to `out` at `at`. */
function sampleBilinear(image: StartImage, u: number, v: number, out: Uint8ClampedArray, at: number): void {
  const fx = Math.min(Math.max(u * image.width - 0.5, 0), image.width - 1);
  const fy = Math.min(Math.max(v * image.height - 0.5, 0), image.height - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(x0 + 1, image.width - 1);
  const y1 = Math.min(y0 + 1, image.height - 1);
  const wx = fx - x0;
  const wy = fy - y0;
  const a = (y0 * image.width + x0) * 4;
  const b = (y0 * image.width + x1) * 4;
  const c = (y1 * image.width + x0) * 4;
  const d = (y1 * image.width + x1) * 4;
  for (let k = 0; k < 3; k += 1) {
    const top = image.data[a + k]! * (1 - wx) + image.data[b + k]! * wx;
    const bottom = image.data[c + k]! * (1 - wx) + image.data[d + k]! * wx;
    out[at + k] = top * (1 - wy) + bottom * wy;
  }
  out[at + 3] = 255;
}

/**
 * Engine R56, textures R24: the albedo start of a set, an RGBA8 image in UV space at `sizePx`. Each texel under a triangle holds the albedo in force on
 * that triangle's material, sampled bilinearly at the texel's own UV; a texel under a triangle whose material has no albedo, and the gutter, are opaque
 * black. A texel under several triangles takes the last one in index order.
 */
export function buildAlbedoStart({ geometry, materialOfTriangle, images, sizePx, flatColours }: AlbedoStartInput): Uint8ClampedArray {
  const start = new Uint8ClampedArray(sizePx * sizePx * 4);
  for (let t = 0; t < sizePx * sizePx; t += 1) start.set(BLACK, t * 4);
  const uv = geometry.getAttribute('uv');
  if (!uv) return start;
  const index = geometry.index;
  const triangleCount = (index ? index.count : geometry.getAttribute('position').count) / 3;
  const corner = (triangle: number, k: number): number => (index ? index.getX(triangle * 3 + k) : triangle * 3 + k);
  for (let triangle = 0; triangle < triangleCount; triangle += 1) {
    const material = materialOfTriangle[triangle] ?? 0;
    const image = images[material] ?? null;
    const flat = image === null ? flatColours?.[material] : undefined;
    if (image === null && flat === undefined) continue; // stays opaque black
    const [a, b, c] = [corner(triangle, 0), corner(triangle, 1), corner(triangle, 2)];
    const ax = uv.getX(a) * sizePx;
    const ay = uv.getY(a) * sizePx;
    const bx = uv.getX(b) * sizePx;
    const by = uv.getY(b) * sizePx;
    const cx = uv.getX(c) * sizePx;
    const cy = uv.getY(c) * sizePx;
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-12) continue;
    const sign = area > 0 ? 1 : -1;
    const xFrom = Math.max(0, Math.floor(Math.min(ax, bx, cx) - 0.5));
    const xTo = Math.min(sizePx - 1, Math.ceil(Math.max(ax, bx, cx) - 0.5));
    const yFrom = Math.max(0, Math.floor(Math.min(ay, by, cy) - 0.5));
    const yTo = Math.min(sizePx - 1, Math.ceil(Math.max(ay, by, cy) - 0.5));
    for (let y = yFrom; y <= yTo; y += 1) {
      for (let x = xFrom; x <= xTo; x += 1) {
        const px = x + 0.5;
        const py = y + 0.5;
        const w0 = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) * sign;
        const w1 = ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * sign;
        const w2 = ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * sign;
        if (w0 < -EDGE_SLACK || w1 < -EDGE_SLACK || w2 < -EDGE_SLACK) continue;
        if (image !== null) sampleBilinear(image, px / sizePx, py / sizePx, start, (y * sizePx + x) * 4);
        else start.set([flat![0], flat![1], flat![2], 255], (y * sizePx + x) * 4);
      }
    }
  }
  return start;
}
