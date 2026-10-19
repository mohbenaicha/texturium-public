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
 * direction layer i's camera looks along. The next layer is always the lowest-numbered one among those within 1e-6 of the best similarity left
 * (deciding pair by pair is not transitive and could pick a layer that is not within tolerance of the best).
 */
export function rankClosestLayers(orbitViewDirection: Direction, viewDirections: readonly Direction[]): number[] {
  const remaining = viewDirections.map((direction, layer) => ({ layer, similarity: cosineBetween(orbitViewDirection, direction) }));
  const ranking: number[] = [];
  while (remaining.length > 0) {
    const best = Math.max(...remaining.map((entry) => entry.similarity));
    const next = remaining.findIndex((entry) => best - entry.similarity <= TIE_EPSILON); // remaining stays in layer order, so this is the lowest number
    ranking.push((remaining.splice(next, 1)[0] as { layer: number }).layer);
  }
  return ranking;
}

// R27: the layer whose camera is closest to the orbit camera, or null when there are no layers.
export function pickClosestLayer(orbitViewDirection: Direction, viewDirections: readonly Direction[]): number | null {
  return rankClosestLayers(orbitViewDirection, viewDirections)[0] ?? null;
}
