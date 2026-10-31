import type { AtlasRender } from '../generation';
import { captureViews, type CaptureViewsDeps } from './captureViews';

export type PreviewAtlasDeps = CaptureViewsDeps;

// Generate R38: the atlas a run with these settings would send, as a PNG to look at. Nothing goes to a provider and nothing is stored.
export async function previewAtlas(request: { atlasSizePx: number; atlasRender: AtlasRender; tileBorder: boolean }, deps: PreviewAtlasDeps): Promise<{ ok: true; value: Blob } | { ok: false; error: string }> {
  const captured = await captureViews(request, deps);
  return captured.ok ? { ok: true, value: captured.value.atlas.png } : { ok: false, error: captured.error.message };
}

export type PreviewAtlasOutcome = Awaited<ReturnType<typeof previewAtlas>>;
