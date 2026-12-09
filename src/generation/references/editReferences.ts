import { findCatalogModel } from '../catalog/findCatalogModel';
import type { ProviderModelRecord } from '../catalog/modelTypes';
import { countUserReferenceSlots } from '../catalog/referenceSlots';
import type { GenerateState, ReferenceEdit, ReferenceImage } from '../generateStore';

// custom R13: the model whose limit the user's references must fit: in Custom the lead sheet's, else the panel's.
export function findReferenceLimitingModel({ catalog, provider, modelId, mode, customPlan }: Pick<GenerateState, 'catalog' | 'provider' | 'modelId' | 'mode' | 'customPlan'>): ProviderModelRecord | null {
  const lead = mode === 'custom' ? customPlan?.sheets[0]?.settings : undefined;
  return lead === undefined ? findCatalogModel(catalog, provider, modelId) : findCatalogModel(catalog, lead.provider, lead.modelId);
}

/** generate R4: appends the images the model has room for, a repeated or already listed id counting once; the rest are reported refused. */
export function addToReferences(references: ReferenceImage[], images: ReferenceImage[], model: ProviderModelRecord | null): { references: ReferenceImage[]; added: number; refused: number } {
  const known = new Set(references.map((reference) => reference.id));
  const fresh = images.filter((image, index) => !known.has(image.id) && images.findIndex((other) => other.id === image.id) === index);
  const room = Math.max(0, countUserReferenceSlots(model) - references.length);
  const accepted = fresh.slice(0, room);
  return { references: [...references, ...accepted], added: accepted.length, refused: fresh.length - accepted.length };
}

/** reference-editor R18: the list with that picture swapped in place; the given list itself for an unknown id. */
export function replaceInReferences(references: ReferenceImage[], id: string, edit: ReferenceEdit): ReferenceImage[] {
  if (!references.some((reference) => reference.id === id)) return references;
  return references.map((reference) => (reference.id !== id ? reference : {
    ...reference,
    blob: edit.blob,
    width: edit.width,
    height: edit.height,
    original: reference.original ?? { blob: reference.blob, mime: reference.blob.type, width: reference.width, height: reference.height },
  }));
}

/** reference-editor R2: the list with the original put back and dropped; the given list itself for a pristine or unknown id. */
export function restoreInReferences(references: ReferenceImage[], id: string): ReferenceImage[] {
  if (!references.some((reference) => reference.id === id && reference.original !== undefined)) return references;
  return references.map((reference) => {
    if (reference.id !== id || reference.original === undefined) return reference;
    const { original, ...rest } = reference;
    return { ...rest, blob: original.blob, width: original.width, height: original.height };
  });
}
