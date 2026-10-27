import type { PictureChannel, PictureRecord } from '../../projects/records/pictureRecords';
import type { TextureChannel } from '../../viewport';

const two = (value: number): string => String(value).padStart(2, '0');

/** The local date and time to the minute, "2026-10-26 10:05"; text that is not a time is returned as it is. */
export function formatMadeAt(iso: string): string {
  const time = new Date(iso);
  if (Number.isNaN(time.getTime())) return iso;
  return `${time.getFullYear()}-${two(time.getMonth() + 1)}-${two(time.getDate())} ${two(time.getHours())}:${two(time.getMinutes())}`;
}

/** Textures R8: albedo-2026-10-26-100507.png. */
export function generatedFileName(picture: PictureRecord): string {
  const time = new Date(picture.createdAt);
  const stamp = Number.isNaN(time.getTime())
    ? 'unknown-time'
    : `${time.getFullYear()}-${two(time.getMonth() + 1)}-${two(time.getDate())}-${two(time.getHours())}${two(time.getMinutes())}${two(time.getSeconds())}`;
  return `${picture.channel}-${stamp}.png`;
}

/** Textures R8: Body-albedo.png; characters a file name cannot carry become "_". */
export const originalFileName = (materialName: string, channel: PictureChannel): string => `${materialName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')}-${channel}.png`;

/** Textures R5: "normal - 2026-10-26 10:05". */
export const generatedPictureName = (picture: PictureRecord): string => `${picture.channel} - ${formatMadeAt(picture.createdAt)}`;

/** The name a button gives an original picture: "Material 1 albedo". */
export const originalPictureName = (materialName: string, channel: TextureChannel): string => `${materialName} ${channel}`;
