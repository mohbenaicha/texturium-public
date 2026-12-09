import { buildOpenRouterPlugin } from '../openrouterModelPlugin';

// MiniMax H3 Image through OpenRouter (generate R50): 1K, 2K and 4K, up to 16 input images in total including the atlas, and the 15 ratios below.
export const miniMaxH3ImagePlugin = buildOpenRouterPlugin({
  id: 'minimax/minimax-h3-image',
  displayName: 'MiniMax H3 Image',
  verifiedAt: '2026-12-07',
  resolutionValues: { '1K': '1K', '2K': '2K', '4K': '4K' },
  maxReferenceImages: 16,
  ratios: [[21, 9], [2, 1], [16, 9], [3, 2], [7, 5], [4, 3], [5, 4], [1, 1], [4, 5], [3, 4], [5, 7], [2, 3], [9, 16], [1, 2], [9, 21]],
});
