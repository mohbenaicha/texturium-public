import { writePicturesZip } from '../../projects/zip/writePicturesZip';
import type { TextureChannel } from '../../viewport';
import { saveBlobAsFile } from '../saveBlobAsFile';
import type { PictureRecord } from '../../projects/records/pictureRecords';
import { generatedFileName, originalFileName } from './pictureNames';
import type { PicturePreview } from './usePicturePreviews';

/** A picture to download: its file name and how to read its PNG (read only when the download starts, textures R20). */
export interface PictureFile {
  name: string;
  read: () => Promise<Blob>;
}

/** Textures R8: a generated picture as a file, `<channel>-<yyyy-mm-dd-hhmmss>.png`. */
export const generatedPictureFile = (picture: PictureRecord, preview: PicturePreview): PictureFile => ({ name: generatedFileName(picture), read: preview.bytes });

/** Textures R8: an original picture as a file, `<material>-<channel>.png`; a roughness or metal picture is the grey channel picture the section shows, not the packed file. */
export const originalPictureFile = (materialName: string, channel: TextureChannel, picture: PicturePreview): PictureFile => ({
  name: originalFileName(materialName, channel),
  read: picture.preview ?? picture.bytes,
});

type Save = (blob: Blob, fileName: string) => void;

const UNREADABLE = 'A picture could not be read, so nothing was downloaded.';

/** Textures R8: saves one picture as a PNG file. Resolves with a message when it could not be done, else null. */
export async function downloadPictureFile(file: PictureFile, save: Save = saveBlobAsFile): Promise<string | null> {
  let blob: Blob;
  try {
    blob = await file.read();
  } catch {
    return UNREADABLE;
  }
  save(blob, file.name);
  return null;
}

/** Textures R10, R11: saves the pictures as one zip. All are read first, so a picture that cannot be read leaves no half file. */
export async function downloadPicturesZip(files: readonly PictureFile[], zipName: string, save: Save = saveBlobAsFile): Promise<string | null> {
  if (files.length === 0) return 'There are no pictures to download.';
  let blobs: Blob[];
  try {
    blobs = await Promise.all(files.map((file) => file.read()));
  } catch {
    return UNREADABLE;
  }
  const chunks: Uint8Array[] = [];
  const written = await writePicturesZip(
    files.map((file, index) => ({ name: file.name, blob: blobs[index]! })),
    new WritableStream<Uint8Array>({ write: (chunk) => void chunks.push(chunk.slice()) }),
  );
  if (!written.ok) return written.error.message;
  save(new Blob(chunks as BlobPart[], { type: 'application/zip' }), zipName);
  return null;
}
