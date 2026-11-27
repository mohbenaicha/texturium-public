// mask-generation R17-R22: the mask run in custom mode: the plan's sheets are each drawn from the albedo and decomposed in one call. Retry passes the checkpoint back.
import { ownImagesOf, readModelAlbedoOf } from '../../textures/modelImageReaders';
import { createSheetModels } from '../buildCustomGenerateInputs';
import { runMaskCustomAction, type RetryMaskCustomState } from '../runMaskCustomAction';
import { defineRunKind, hasShownModelAndMaterials } from '../runKind';
import { previewAlbedoMaskAtlas } from './atlasPreviews';

export const masksCustomRunKind = defineRunKind({
  isReady: hasShownModelAndMaterials,
  run: async (env, signal, resume: RetryMaskCustomState | null, keepWithout) => {
    const { viewport, engineModel: model, materials, textures, backends, store, ports } = env;
    const { catalog, maxTextureSize } = env.panel.getState();
    return runMaskCustomAction(env.projectId, {
      panel: env.panel,
      run: ports.runMaskCustom,
      runDeps: {
        renderer: viewport.renderer,
        model,
        engine: { ...ports.customEngine, captureLabelledSheet: ports.engine.captureLabelledSheet },
        models: createSheetModels(catalog, maxTextureSize),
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
      ...(keepWithout ? { keepWithout } : {}),
    });
  },
  previewAtlas: previewAlbedoMaskAtlas,
  offersKeepWithout: true,
});
