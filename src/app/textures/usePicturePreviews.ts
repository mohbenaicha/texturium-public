import { useCallback, useEffect, useRef } from 'react';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { PictureRecord } from '../../projects/records/pictureRecords';
import { thumbnailOfFile, type ModelTextureRecord } from '../../viewport';

/** What the grid and the enlarged card need of a picture, whether the model file or the project holds it. */
export type PicturePreview = Pick<ModelTextureRecord, 'width' | 'height' | 'colorSpace' | 'bytes' | 'preview' | 'thumbnail' | 'shows'>;

function makePreview(store: Pick<ProjectStore, 'readBlob'>, projectId: string, picture: PictureRecord): PicturePreview {
  const bytes = async (): Promise<Blob> => {
    const blob = await store.readBlob(projectId, picture.blobKey);
    if (blob === null) throw new Error('This picture could not be read.');
    return blob;
  };
  return { width: picture.width, height: picture.height, colorSpace: picture.channel === 'albedo' ? 'srgb' : 'linear', bytes, thumbnail: thumbnailOfFile(bytes, picture.width, picture.height) };
}

/**
 * Textures R5, R20: the preview of each generated picture, made once per picture id and kept while the picture is listed. Nothing is read
 * until the grid or the card asks for it; the small copy is made from the file once (viewport-layout R28).
 */
export function usePicturePreviews(store: Pick<ProjectStore, 'readBlob'>, projectId: string, pictures: readonly PictureRecord[]): (picture: PictureRecord) => PicturePreview {
  const kept = useRef(new Map<string, PicturePreview>());
  useEffect(() => {
    const listed = new Set(pictures.map((picture) => picture.id));
    for (const id of [...kept.current.keys()]) if (!listed.has(id)) kept.current.delete(id);
  }, [pictures]);
  return useCallback(
    (picture) => {
      let preview = kept.current.get(picture.id);
      if (preview === undefined) {
        preview = makePreview(store, projectId, picture);
        kept.current.set(picture.id, preview);
      }
      return preview;
    },
    [store, projectId],
  );
}
