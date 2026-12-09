// generate R19: the standard albedo run.
import { runGenerateAction, type RetryState } from '../../generateAction';
import { defineRunKind, hasShownModel } from '../runKind';
import { previewColourAtlas } from './atlasPreviews';

export const albedoRunKind = defineRunKind({
  isReady: hasShownModel,
  run: async (env, signal, resume: RetryState | null) => {
    const { viewport, engineModel: model, backends, store, ports } = env;
    return runGenerateAction(env.projectId, {
      panel: env.panel,
      run: ports.run,
      runDeps: {
        renderer: viewport.renderer,
        model,
        engine: ports.engine,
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
    });
  },
  previewAtlas: previewColourAtlas,
});
