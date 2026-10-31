import type { PictureRecord } from '../../projects/records/pictureRecords';
import type { PictureFile } from './downloadPictures';
import type { PicturePreview } from './usePicturePreviews';
import type { PictureActions } from './usePictureActions';

/** What every section of the Materials tab needs besides its own pictures; one object so the sections take few props. */
export interface PictureSectionContext {
  actions: PictureActions;
  previewOf: (picture: PictureRecord) => PicturePreview;
  unreadable: ReadonlySet<string>; // ids of generated pictures that could not be shown (textures R13)
  lockReason: string | null; // why a change is off, or null (textures R18)
  projectName: string;
  openCard: (title: string, preview: PicturePreview, file: PictureFile) => void; // `file` is what the viewer's Download saves
  downloadOne: (file: PictureFile) => void;
  downloadMany: (files: PictureFile[], zipName: string) => void;
}
