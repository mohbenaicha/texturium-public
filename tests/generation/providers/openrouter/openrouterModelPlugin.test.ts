import { describe, expect, it } from 'vitest';
import { buildOpenRouterPlugin } from '../../../../src/generation/providers/openrouter/openrouterModelPlugin';

const spec = { id: 'x/y', displayName: 'Y', verifiedAt: '2026-12-09', ratios: [[1, 1]] as const, maxReferenceImages: 4 };

describe('buildOpenRouterPlugin (R44, R47)', () => {
  it('R47 a plug-in that names a key with no known pixel size is refused, not given 1024 px', () => {
    expect(() => buildOpenRouterPlugin({ ...spec, resolutionValues: { '8K': '8K' } })).toThrow(/no pixel size is known for the key 8K/);
  });

  it('R47 the keys 1K, 2K and 4K get 1024, 2048 and 4096 px', () => {
    const plugin = buildOpenRouterPlugin({ ...spec, resolutionValues: { '1K': '1K', '2K': '2K', '4K': '4K' } });
    expect(plugin.row.resolutions).toEqual([{ key: '1K', sizePx: 1024 }, { key: '2K', sizePx: 2048 }, { key: '4K', sizePx: 4096 }]);
  });
});
