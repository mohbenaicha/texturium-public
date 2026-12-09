// generate R38, mask-generation R23: the two atlases a preview can show. No run, no provider, no log row.
import { ownImagesOf, readModelAlbedoOf } from '../../textures/modelImageReaders';
import type { RunKind } from '../runKind';

// The projection run's atlas, with the panel's render and tile border.
export const previewColourAtlas: RunKind['previewAtlas'] = async ({ panel, ports }, { viewport, model, atlasSizePx }) => {
  const { atlasRender, tileBorder } = panel.getState();
  return ports.previewAtlas(
    { atlasSizePx, atlasRender, tileBorder },
    { renderer: viewport.renderer, model, engine: ports.engine, snapshotLook: () => viewport.snapshotLook(), signal: new AbortController().signal },
  );
};

// A mask run's atlas, drawn from the albedo.
export const previewAlbedoMaskAtlas: RunKind['previewAtlas'] = async ({ projectId, materials, textures, store, ports }, { viewport, model, atlasSizePx }) => {
  if (materials === null) return { ok: false, error: 'The model is not ready yet.' };
  return ports.previewMaskAtlas(
    { projectId, materials: ownImagesOf(textures, materials), atlasSizePx },
    { renderer: viewport.renderer, model, engine: ports.engine, store, decodeImage: ports.decodeImage, readModelAlbedo: readModelAlbedoOf(textures), signal: new AbortController().signal },
  );
};
