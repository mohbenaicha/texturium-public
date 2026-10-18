import { LAYER_COUNT } from './layerValues';

// How the six core layers share the surface (R43). Indexed [i][j] by layer.
export interface OverlapTable {
  area: number[][]; // texels both i and j see; the diagonal is the texels i sees. Symmetric.
  meanG: number[][]; // mean geometric weight G of layer i over the texels both i and j see (0 where there are none)
}

export function createEmptyOverlapTable(): OverlapTable {
  const empty = (): number[][] => Array.from({ length: LAYER_COUNT }, () => new Array<number>(LAYER_COUNT).fill(0));
  return { area: empty(), meanG: empty() };
}
