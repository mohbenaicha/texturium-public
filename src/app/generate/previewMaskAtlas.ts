import type { PictureTarget } from '../../projects/ProjectStore';
import type { PreviewAtlasOutcome } from '../previewAtlas';
import { captureMaskAtlas, type CaptureMaskAtlasDeps } from './captureMaskViews';
import { loadMaskAlbedo } from './loadMaskAlbedo';

export type PreviewMaskAtlasDeps = CaptureMaskAtlasDeps & Parameters<typeof loadMaskAlbedo>[1];

/** mask-generation R23: the atlas a mask run would send (albedo, no tile border, six core cameras), as a PNG to look at. Nothing goes to a provider and nothing is stored. */
export async function previewMaskAtlas(request: { projectId: string; materials: PictureTarget[]; atlasSizePx: number }, deps: PreviewMaskAtlasDeps): Promise<PreviewAtlasOutcome> {
  const albedo = await loadMaskAlbedo(request, deps);
  if (!albedo.ok) return { ok: false, error: albedo.error.message };
  try {
    const captured = await captureMaskAtlas(request, albedo.value, deps);
    return captured.ok ? { ok: true, value: captured.value.atlas.png } : { ok: false, error: captured.error.message };
  } finally {
    albedo.value.close();
  }
}
