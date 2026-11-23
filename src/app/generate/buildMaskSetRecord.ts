import { paletteFor, type Component, type MaterialMatch } from '../../materialMasks';
import type { AtlasRecord, CameraRecord, SelectionRecord } from '../../projection/engine';
import type { ReturnedImageRecord } from '../../projection/engine';
import type { NewSetInput } from '../../projects/ProjectStore';
import { setImageBlobKey } from '../../projects/records/blobKeys';

export interface MaskSetParts {
  setId: string;
  createdAt: string;
  userPrompt: string;
  describeModelId: string;
  provider: NewSetInput['provider'];
  modelId: string;
  resolutionKey: NewSetInput['sheetRequests'][number]['resolutionKey'];
  quality: string | null;
  components: ReadonlyArray<Component>;
  matches: MaterialMatch[] | null; // only when they were ready when the set was saved; otherwise written later (R12)
  albedoPictureId: string | null;
  componentIds?: readonly string[];
  replaceCurrent?: boolean;
  atlas: AtlasRecord;
  cameras: CameraRecord[];
  selection: SelectionRecord;
  imageRecord: Omit<ReturnedImageRecord, 'blobKey'>;
  layerValues: NewSetInput['layerValues'];
}

interface MaskPlanParts {
  userPrompt: string;
  describeModelId: string;
  components: ReadonlyArray<Component>;
  matches: MaterialMatch[] | null;
  albedoPictureId: string | null; // null: the model's own albedo (textures R24)
  componentIds?: readonly string[]; // one per component (mask-mode R27); minted here when absent
  replaceCurrent?: boolean; // mask-mode R25
}

/** mask-generation R15: the plan of a mask set: the components, palette entry k for component k, the source albedo and the matches when known. */
export function buildMaskPlan(parts: MaskPlanParts): NonNullable<NewSetInput['maskPlan']> {
  const userPrompt = parts.userPrompt.trim();
  const ids = parts.componentIds ?? parts.components.map(() => crypto.randomUUID()); // mask-mode R27: minted here when the caller has none
  return {
    albedoPictureId: parts.albedoPictureId,
    describeModelId: parts.describeModelId,
    userPrompt,
    components: parts.components.map((component, k) => ({ id: ids[k]!, name: component.name, description: component.description, location: component.location })),
    palette: paletteFor(parts.components.length),
    ...(parts.replaceCurrent === true ? { replaceCurrent: true } : {}),
    ...(parts.matches === null ? {} : { matches: parts.matches.map((match) => ({ ...match, top3: [...match.top3] })) }),
  };
}

/** mask-generation R22: a custom run's set record (one image per sheet) made a mask set: kind `mask`, the user's description as the prompt, the plan, no enhanced prompt. */
export function asMaskSetRecord(record: NewSetInput, maskPlan: NonNullable<NewSetInput['maskPlan']>): NewSetInput {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- dropped on purpose
  const { enhancedPrompt: _none, ...rest } = record;
  return { ...rest, kind: 'mask', prompt: maskPlan.userPrompt, maskPlan };
}

/**
 * mask-generation R15: the mask set of a run. Kind `mask`, the six core cameras all on its one image, no auxiliary view, no enhanced prompt, and the plan
 * (components, palette entry k for component k, the source albedo, the matches when known).
 */
export function buildMaskSetRecord(parts: MaskSetParts): NewSetInput {
  const userPrompt = parts.userPrompt.trim();
  return {
    id: parts.setId,
    kind: 'mask',
    createdAt: parts.createdAt,
    prompt: userPrompt,
    provider: parts.provider,
    modelId: parts.modelId,
    atlases: [parts.atlas],
    cameras: parts.cameras.map((camera) => ({ ...camera, imageIndex: 0 })),
    selection: { ...parts.selection, auxCameraIds: [], requiredAuxCount: 0 },
    images: [{ ...parts.imageRecord, blobKey: setImageBlobKey(parts.setId, 0) }],
    sheetRequests: [{ provider: parts.provider, modelId: parts.modelId, resolutionKey: parts.resolutionKey, quality: parts.quality }],
    layerValues: parts.layerValues,
    status: 'ready',
    maskPlan: buildMaskPlan(parts),
  };
}
