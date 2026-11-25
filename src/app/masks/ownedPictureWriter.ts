import type { PixelImage } from '../../materialMasks';
import type { PictureTarget, ProjectStore } from '../../projects/ProjectStore';
import type { StoreError } from '../../projects/storeError';

export interface OwnedMaps {
  rough: PixelImage; // read in the green channel; every colour channel carries the value
  metal: PixelImage; // read in the blue channel
}

export interface OwnedPictureIds {
  rough: string | null;
  metal: string | null;
}

export interface OwnedWriterDeps {
  store: Pick<ProjectStore, 'loadProject' | 'saveGeneratedPicture' | 'rewriteGeneratedPicture' | 'applyPicture'>;
  projectId: string;
  materials: readonly PictureTarget[];
  encode(map: PixelImage): Promise<Blob>;
}

export interface OwnedWrite {
  setId: string;
  ids: OwnedPictureIds;
  maps: OwnedMaps;
  /** 'all': a new bake applies a recreated picture to every material (textures R7); 'empty': an edit applies it only where a slot holds nothing for that channel. */
  applyTo: 'all' | 'empty';
  /** Mask-bake-session R11: the maps to write (default both). A map not named is left alone, unless `recreateMissing` and its picture is gone from the project. */
  only?: readonly ('rough' | 'metal')[];
  /** Mask-bake-session R11: a flush point also recreates a picture the user deleted, whether or not an edit flagged it. */
  recreateMissing?: boolean;
}

export type OwnedWriteResult = { ok: true; value: OwnedPictureIds; notApplied?: true } | { ok: false; error: StoreError };

const CHANNELS = ['rough', 'metal'] as const;

/**
 * Mask-mode R14: writes the two owned pictures. A picture that still exists is rewritten in place (its id and slots stay); one the user deleted, or that the record
 * never had, is created again and applied to the slots `applyTo` allows. Only a caller that saves (the idle saver, a flush point, a new bake) calls this: an edit never does.
 */
export async function writeOwnedPictures(deps: OwnedWriterDeps, { setId, ids, maps, applyTo, only, recreateMissing = false }: OwnedWrite): Promise<OwnedWriteResult> {
  const { store, projectId, materials, encode } = deps;
  const loaded = await store.loadProject(projectId);
  if (!loaded.ok) return loaded;
  const { pictures, slots } = loaded.value;
  const result: OwnedPictureIds = { rough: ids.rough, metal: ids.metal };
  let notApplied = false;
  for (const channel of CHANNELS) {
    const map = maps[channel];
    const id = ids[channel];
    const exists = id !== null && pictures.some((picture) => picture.id === id);
    if (only !== undefined && !only.includes(channel) && (exists || !recreateMissing)) continue; // R11: a picture no edit changed is not encoded or written
    const png = await encode(map);
    if (exists && id !== null) {
      const rewritten = await store.rewriteGeneratedPicture(projectId, id, png);
      if (!rewritten.ok) return rewritten;
      continue;
    }
    const saved = await store.saveGeneratedPicture(projectId, png, { channel, width: map.width, height: map.height, origin: { kind: 'masks', setId } });
    if (!saved.ok) return saved;
    result[channel] = saved.value.id;
    const targets = applyTo === 'all' ? [...materials] : materials.filter((material) => !slots.some((slot) => slot.channel === channel && slot.materialIndex === material.materialIndex));
    if (targets.length > 0) {
      const applied = await store.applyPicture(projectId, saved.value.id, targets);
      if (!applied.ok) notApplied = true;
    }
  }
  return notApplied ? { ok: true, value: result, notApplied: true } : { ok: true, value: result };
}
