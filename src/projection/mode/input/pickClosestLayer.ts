export interface Direction {
  x: number;
  y: number;
  z: number;
}

// Dot products closer than this are the same distance away; rounding in the camera maths must not decide a tie.
const TIE_EPSILON = 1e-6;

const lengthOf = (d: Direction): number => Math.hypot(d.x, d.y, d.z);

function cosineBetween(a: Direction, b: Direction): number {
  const length = lengthOf(a) * lengthOf(b);
  return length === 0 ? -1 : (a.x * b.x + a.y * b.y + a.z * b.z) / length;
}

/**
 * Layer indexes from the one whose camera looks most like the orbit camera to the least (mode R18, R27). `viewDirections[i]` is the
 * direction layer i's camera looks along. Layers within 1e-6 of each other in similarity are equal, and the lower layer number comes first.
 */
export function rankClosestLayers(orbitViewDirection: Direction, viewDirections: readonly Direction[]): number[] {
  const scored = viewDirections.map((direction, layer) => ({ layer, similarity: cosineBetween(orbitViewDirection, direction) }));
  scored.sort((a, b) => (Math.abs(a.similarity - b.similarity) <= TIE_EPSILON ? a.layer - b.layer : b.similarity - a.similarity));
  return scored.map((entry) => entry.layer);
}

// R27: the layer whose camera is closest to the orbit camera, or null when there are no layers.
export function pickClosestLayer(orbitViewDirection: Direction, viewDirections: readonly Direction[]): number | null {
  return rankClosestLayers(orbitViewDirection, viewDirections)[0] ?? null;
}
