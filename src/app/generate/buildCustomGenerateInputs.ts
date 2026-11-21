import { findCatalogModel, listCanvases, optionsForModel, pickEnhancerModel, type GenerateState, type ModelCatalog, type SheetSettings } from '../../generation';
import type { ImageSizeCaps } from '../buildGenerateInputs';
import type { CustomCheckpoint, CustomGenerateDeps, CustomGenerateInputs } from './customTypes';

/** Custom R12: the canvases a sheet's model returns and the square side its resolution key stands for, read from the model list. */
export function createSheetModels(catalog: ModelCatalog, maxTextureSize: number): CustomGenerateDeps['models'] {
  return {
    listCanvases: (settings: SheetSettings, idealAspect?: number) => {
      const rule = findCatalogModel(catalog, settings.provider, settings.modelId)?.canvases;
      return rule === undefined ? [] : listCanvases(rule, settings.resolutionKey, idealAspect);
    },
    sizeOf: (settings: SheetSettings) => {
      const model = findCatalogModel(catalog, settings.provider, settings.modelId);
      return model === null ? 0 : (optionsForModel(model, maxTextureSize).resolutions.find((option) => option.key === settings.resolutionKey)?.sizePx ?? 0);
    },
  };
}

/**
 * Custom R13, R29: the panel's fields as the inputs of one custom run; null when there is no confirmed plan or no enhancer (the panel would have
 * refused). Keep without asks no provider, so it needs neither: it runs on the plan the failed run used and carries no enhancer.
 */
export function buildCustomGenerateInputs(projectId: string, state: GenerateState, sizes: ImageSizeCaps, resume?: CustomCheckpoint, keepWithout?: boolean): CustomGenerateInputs | null {
  const enhancer = pickEnhancerModel(state);
  const plan = keepWithout === true ? (resume?.used?.plan ?? state.customPlan) : state.customPlan;
  if (plan === null || (enhancer === null && keepWithout !== true)) return null;
  const enhancerLevel = enhancer === null ? null : (findCatalogModel(state.catalog, enhancer.provider, enhancer.modelId)?.enhancerLevel ?? null);
  return {
    projectId,
    prompt: state.prompt,
    channel: 'albedo', // a projection run makes albedo; Normal has its own run (normal-map R7)
    references: state.references.map((reference) => reference.blob),
    plan,
    atlasRender: state.atlasRender,
    tileBorder: state.tileBorder,
    enhancer,
    enhancerLevel,
    ...sizes,
    ...(state.enhancerSnapshot === null ? {} : { enhancerSnapshot: state.enhancerSnapshot }),
    ...(resume === undefined ? {} : { resume }),
    ...(keepWithout === true ? { keepWithout } : {}),
  };
}
