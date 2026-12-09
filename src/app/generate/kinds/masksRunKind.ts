// mask-generation R3-R12: describe, then one image call on the albedo atlas, then a mask set that opens in projection mode. Retry passes the checkpoint back.
import { ownImagesOf, readModelAlbedoOf } from '../../textures/modelImageReaders';
import { runMaskAction, type RetryMaskState } from '../runMaskAction';
import { defineRunKind, hasShownModelAndMaterials } from '../runKind';
import { previewAlbedoMaskAtlas } from './atlasPreviews';

export const masksRunKind = defineRunKind({
  isReady: hasShownModelAndMaterials,
  run: async (env, signal, resume: RetryMaskState | null) => {
    const { viewport, engineModel: model, materials, textures, backends, store, ports } = env;
    return runMaskAction(env.projectId, {
      panel: env.panel,
      run: ports.runMask,
      runDeps: {
        renderer: viewport.renderer,
        model,
        engine: ports.engine,
        createImageGenerator: backends.createImageGenerator,
        createPromptEnhancer: backends.createPromptEnhancer,
        keys: backends.keys,
        store,
        ensureMasksPackage: env.ensureMasksPackage,
        matching: ports.maskMatching,
        decodeImage: ports.decodeImage,
        waitForPaint: ports.waitForPaint,
        newId: ports.newId,
        now: ports.now,
        readModelAlbedo: readModelAlbedoOf(textures),
      },
      materials: ownImagesOf(textures, materials),
      loadImageSizes: env.loadImageSizes,
      signal,
      enterGenerated: env.enterGenerated,
      isCurrentRun: env.isCurrentRun,
      log: env.log,
      makePreview: ports.makePreview,
      now: () => ports.now().getTime(),
      ...(resume === null ? {} : { resume }),
    });
  },
  previewAtlas: previewAlbedoMaskAtlas,
});
