import type { CanvasRule, RatioList } from '../../catalog/canvasRules';
import type { ResolutionKey } from '../../catalog/modelTypes';

// Nano Banana 3 (generate R52, R54): the 14 ratios the docs list, each with the pixel size the docs print for each key. The sizes are total
// pixel-area tiers, not a fixed long side, so each one is stored here as printed (docs/api/gemini-nano-banana-3.md).
const TABLE: readonly (readonly [string, readonly (readonly [number, number])[]])[] = [
  ['1:1', [[1024, 1024], [2048, 2048], [4096, 4096], [8192, 8192]]],
  ['1:4', [[512, 2048], [1024, 4096], [2048, 8192], [4096, 16384]]],
  ['1:8', [[352, 2816], [704, 5632], [1408, 11264], [2816, 22528]]],
  ['2:3', [[832, 1248], [1664, 2496], [3328, 4992], [6656, 9984]]],
  ['3:2', [[1248, 832], [2496, 1664], [4992, 3328], [9984, 6656]]],
  ['3:4', [[864, 1152], [1752, 2336], [3504, 4672], [7008, 9344]]],
  ['4:1', [[2048, 512], [4096, 1024], [8192, 2048], [16384, 4096]]],
  ['4:3', [[1152, 864], [2336, 1752], [4672, 3504], [9344, 7008]]],
  ['4:5', [[895, 1120], [1817, 2272], [3634, 4544], [7268, 9088]]],
  ['5:4', [[1120, 895], [2272, 1817], [4544, 3634], [9088, 7268]]],
  ['8:1', [[2816, 352], [5632, 704], [11264, 1408], [22528, 2816]]],
  ['9:16', [[756, 1344], [1530, 2720], [3060, 5440], [6120, 10880]]],
  ['16:9', [[1344, 756], [2720, 1530], [5440, 3060], [10880, 6120]]],
  ['21:9', [[1493, 640], [3061, 1312], [6122, 2624], [12244, 5248]]],
];

const KEYS: readonly ResolutionKey[] = ['1K', '2K', '4K', '8K'];

export const NANO_BANANA_3_SIZES: ReadonlySet<ResolutionKey> = new Set(KEYS);

// The ratio names of the table, used to name the ratio of a canvas (its shape, within 1%).
export const NANO_BANANA_3_RATIOS: RatioList = TABLE.map(([name]) => {
  const [w, h] = name.split(':').map(Number) as [number, number];
  return [w, h] as const;
});

// The canvases of each key: the table rows, in the docs' order (one canvas per ratio).
export const NANO_BANANA_3_CANVASES: CanvasRule = {
  kind: 'list',
  byResolution: Object.fromEntries(KEYS.map((key, index) => [key, TABLE.map(([, sizes]) => ({ width: sizes[index]![0], height: sizes[index]![1] }))])),
};
