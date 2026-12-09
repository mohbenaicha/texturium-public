// normal-map R7, R11: one call on the albedo picture in force; no viewport, engine capture or projection set is involved. Retry repeats the call.
import { ownImagesOf, readModelAlbedoOf } from '../../textures/modelImageReaders';
import { defaultDeps } from '../generateHostPorts';
import { runNormalAction, type RetryNormalState } from '../runNormalAction';
import { defineRunKind, hasListedMaterials } from '../runKind';
import { previewColourAtlas } from './atlasPreviews';

export const normalRunKind = defineRunKind({
  isReady: hasListedMaterials,
  run: async (env, signal, resume: RetryNormalState | null) => {
    const { engineModel: model, materials, textures, backends, store, ports } = env;
    const pixelDeps = ports.normalPixels ?? defaultDeps.normalPixels;
    return runNormalAction(env.projectId, {
      panel: env.panel,
      run: ports.runNormal,
      runDeps: {
        store,
        keys: backends.keys,
        createImageGenerator: backends.createImageGenerator,
        engine: { validateReturned: ports.engine.validateReturned },
        pixels: { readMesh: () => (model === null ? null : pixelDeps.readUvMesh(model)), work: pixelDeps.work, decodePicture: pixelDeps.decodePicture, encodePicture: pixelDeps.encodePicture },
        readModelAlbedo: readModelAlbedoOf(textures),
      },
      materials: ownImagesOf(textures, materials),
      signal,
      isCurrentRun: env.isCurrentRun,
      log: env.log,
      makePreview: ports.makePreview,
      onPicturesChanged: env.onPicturesChanged,
      now: () => ports.now().getTime(),
      ...(resume === null ? {} : { resume }),
    });
  },
  previewAtlas: previewColourAtlas, // the Normal panel shows no atlas preview; asked anyway, it answers with the projection atlas
});
