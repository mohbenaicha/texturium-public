import { describe, expect, it } from 'vitest';
import { buildOpenRouterBody } from '../../../../../src/generation/providers/openrouter/openrouterRequests';
import { miniMaxH3ImagePlugin } from '../../../../../src/generation/providers/openrouter/models/miniMaxH3Image';
import { OPENROUTER_MODELS } from '../../../../../src/generation/providers/openrouter/registry';

describe('MiniMax H3 Image plug-in (R50)', () => {
  it('R50 is the OpenRouter model minimax/minimax-h3-image, verified 2026-12-07, with no quality levels and 16 input images in total', () => {
    expect(miniMaxH3ImagePlugin.row.id).toBe('minimax/minimax-h3-image');
    expect(miniMaxH3ImagePlugin.row.provider).toBe('openrouter');
    expect(miniMaxH3ImagePlugin.row.verifiedAt).toBe('2026-12-07');
    expect(miniMaxH3ImagePlugin.row.qualityLevels).toEqual([]);
    expect(miniMaxH3ImagePlugin.row.maxReferenceImages).toBe(16);
  });

  it('R50 keys 1K, 2K and 4K are offered and send resolution 1K, 2K and 4K', () => {
    const keys = miniMaxH3ImagePlugin.row.resolutions.map((option) => [option.key, option.sizePx]);
    expect(keys).toEqual([['1K', 1024], ['2K', 2048], ['4K', 4096]]);
    expect(miniMaxH3ImagePlugin.wire.resolutionValues).toEqual({ '1K': '1K', '2K': '2K', '4K': '4K' });
  });

  it('R50 its canvases are the 15 listed ratios, and 21:9 is among them', () => {
    expect(miniMaxH3ImagePlugin.wire.ratios).toHaveLength(15);
    expect(miniMaxH3ImagePlugin.wire.ratios).toContainEqual([21, 9]);
    expect(miniMaxH3ImagePlugin.wire.ratios).toContainEqual([9, 21]);
  });

  it('R50 a 2K square request holds resolution 2K and aspect ratio 1:1, and nothing beyond R45 fields', () => {
    const body = buildOpenRouterBody({ prompt: 'weathered steel', resolutionKey: '2K', images: [] }, miniMaxH3ImagePlugin);
    expect(body).toEqual({ ok: true, value: { model: 'minimax/minimax-h3-image', prompt: 'weathered steel', resolution: '2K', aspect_ratio: '1:1' } });
  });

  it('R50 a 21:9 canvas at 1K is accepted and sends aspect ratio 21:9', () => {
    const body = buildOpenRouterBody({ prompt: 'p', resolutionKey: '1K', images: [], canvas: { width: 2100, height: 900 } }, miniMaxH3ImagePlugin);
    expect(body.ok && body.value['aspect_ratio']).toBe('21:9');
  });

  it('R50 the plug-in is registered once in the OpenRouter registry', () => {
    const ids = OPENROUTER_MODELS.map((plugin) => plugin.row.id);
    expect(ids.filter((id) => id === 'minimax/minimax-h3-image')).toHaveLength(1);
  });
});
