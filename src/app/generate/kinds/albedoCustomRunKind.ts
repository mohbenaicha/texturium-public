// custom R13-R20, R29: the albedo run of a confirmed plan; Retry and Keep without pass the failed run's state back.
import { createSheetModels } from '../buildCustomGenerateInputs';
import { runCustomAction, type RetryCustomState } from '../runCustomAction';
import { defineRunKind, hasShownModel } from '../runKind';
import { previewColourAtlas } from './atlasPreviews';

export const albedoCustomRunKind = defineRunKind({
  isReady: hasShownModel,
  run: async (env, signal, resume: RetryCustomState | null, keepWithout) => {
    const { viewport, engineModel: model, backends, store, ports } = env;
    const { catalog, maxTextureSize } = env.panel.getState();
    return runCustomAction(env.projectId, {
      panel: env.panel,
      run: ports.runCustom,
      runDeps: {
        renderer: viewport.renderer,
        model,
        engine: ports.customEngine,
        models: createSheetModels(catalog, maxTextureSize),
        snapshotLook: () => viewport.snapshotLook(),
        createImageGenerator: backends.createImageGenerator,
        createPromptEnhancer: backends.createPromptEnhancer,
        keys: backends.keys,
        store,
        decodeImage: ports.decodeImage,
        scaleImage: ports.scaleImage,
        fingerprintImage: ports.fingerprintImage,
        waitForPaint: ports.waitForPaint,
        newId: ports.newId,
        now: ports.now,
      },
      loadImageSizes: env.loadImageSizes,
      signal,
      enterGenerated: env.enterGenerated,
      isCurrentRun: env.isCurrentRun,
      log: env.log,
      makePreview: ports.makePreview,
      ...(resume === null ? {} : { resume }),
      ...(keepWithout ? { keepWithout } : {}),
    });
  },
  previewAtlas: previewColourAtlas,
  offersKeepWithout: true,
});
