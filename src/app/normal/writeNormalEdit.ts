import type { PixelPicture } from '../../generation/normal/uprightTypes';
import type { ReauthorParams } from '../../normalRecipe/reauthorParams';
import type { ProjectStore } from '../../projects/ProjectStore';

export interface NormalEditWrite {
  saveNormalEdit(input: Parameters<ProjectStore['saveNormalEdit']>[1]): ReturnType<ProjectStore['saveNormalEdit']>;
  encodePng(pixels: PixelPicture): Promise<Blob>;
  pictureId: string;
  pixels: PixelPicture;
  params: ReauthorParams;
  base: Blob | undefined; // only for the first write of a picture with no recipe (R16)
}

/** One write of the panel (R13): encode the pixels, hand them to the store. Never throws: a failure of either step is `failed`; a picture deleted meanwhile is `gone` (I12). */
export async function writeNormalEdit(write: NormalEditWrite): Promise<'done' | 'failed' | 'gone'> {
  try {
    const png = await write.encodePng(write.pixels);
    const stored = await write.saveNormalEdit({ pictureId: write.pictureId, png, params: write.params, ...(write.base === undefined ? {} : { base: write.base }) });
    if (!stored.ok) return 'failed';
    return stored.value === 'gone' ? 'gone' : 'done';
  } catch {
    return 'failed';
  }
}
