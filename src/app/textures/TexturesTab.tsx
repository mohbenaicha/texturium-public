import { useMemo, useState } from 'react';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { PictureRecord, SlotRecord } from '../../projects/records/pictureRecords';
import type { ModelMaterialRecord, ModelTextureRecord, ShadingMode } from '../../viewport';
import { ShadingModeControl } from '../ShadingModeControl';
import { ActiveSection } from './ActiveSection';
import { describePictures, validSlots } from './describePictures';
import { downloadPictureFile, downloadPicturesZip, type PictureFile } from './downloadPictures';
import { groupTexturesByMaterial } from './groupTexturesByMaterial';
import { OriginalMaterialSection } from './OriginalMaterialSection';
import type { PictureSectionContext } from './pictureSectionContext';
import { PreviouslyGeneratedSection } from './PreviouslyGeneratedSection';
import { TextureOverlayCard } from './TextureOverlayCard';
import { usePictureActions } from './usePictureActions';
import { usePicturePreviews, type PicturePreview } from './usePicturePreviews';
import './TexturesTab.css';

interface TexturesTabProps {
  store: Pick<ProjectStore, 'readBlob' | 'applyPicture' | 'clearSlots' | 'deletePictures'>;
  projectId: string;
  projectName: string;
  project: { pictures: PictureRecord[]; slots: SlotRecord[] } | null; // null: no model is shown
  originals: ModelTextureRecord[] | null; // the model file's own pictures
  materials: ModelMaterialRecord[] | null;
  unreadable: ReadonlySet<string>; // generated pictures that could not be shown on the model
  lockReason: string | null; // why nothing may change now (textures R18)
  refresh: () => Promise<void>; // re-reads the project's pictures and slots after a change
  shadingMode: ShadingMode;
  onShadingModeChange: (mode: ShadingMode) => void;
}

const NO_PICTURES: PictureRecord[] = [];
const NO_SLOTS: SlotRecord[] = [];

// The Materials tab (textures R1): the shading control, then Active, Previously generated and one Original section per material, and the large card for the picture that was clicked.
export function TexturesTab({ store, projectId, projectName, project, originals, materials, unreadable, lockReason, refresh, shadingMode, onShadingModeChange }: TexturesTabProps): React.JSX.Element {
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [card, setCard] = useState<{ title: string; preview: PicturePreview; file: PictureFile } | null>(null);
  const [downloadMessage, setDownloadMessage] = useState<string | null>(null);
  const pictures = project?.pictures ?? NO_PICTURES;
  const actions = usePictureActions({ store, projectId, materials, pictures, slots: project?.slots ?? NO_SLOTS, lockReason, refresh });
  const previewOf = usePicturePreviews(store, projectId, pictures);

  const shown = project !== null && originals !== null && materials !== null;
  const valid = useMemo(() => (shown ? validSlots(project, materials) : []), [shown, project, materials]);
  const described = useMemo(() => (shown ? describePictures(project, originals, materials) : { active: [], previous: [] }), [shown, project, originals, materials]);

  const context: PictureSectionContext = {
    actions,
    previewOf,
    unreadable,
    lockReason,
    projectName,
    openCard: (title, preview, file) => setCard({ title, preview, file }),
    downloadOne: (file: PictureFile) => void downloadPictureFile(file).then(setDownloadMessage),
    downloadMany: (files, zipName) => void downloadPicturesZip(files, zipName).then(setDownloadMessage),
  };
  const isOpen = (id: string, fallback: boolean): boolean => toggled[id] ?? fallback;
  const setOpen = (id: string) => (open: boolean) => setToggled((current) => ({ ...current, [id]: open }));
  const message = actions.message ?? downloadMessage;

  return (
    <div className="textures-tab" data-tutorial="textures-tab">
      <ShadingModeControl value={shadingMode} onChange={onShadingModeChange} />
      {message !== null && (
        <p className="textures-tab__problem" role="status">
          {message}
        </p>
      )}
      <ActiveSection groups={described.active} slots={valid} materials={materials ?? []} hasModel={shown} open={isOpen('active', true)} onOpenChange={setOpen('active')} context={context} />
      <PreviouslyGeneratedSection pictures={described.previous} open={isOpen('previous', false)} onOpenChange={setOpen('previous')} context={context} />
      {originals !== null &&
        groupTexturesByMaterial(originals).map((group) => {
          const id = `original-${group.entries[0]!.info.materialIndex}`;
          return (
            <OriginalMaterialSection
              key={id}
              group={group}
              overridden={(materialIndex, channel) => valid.some((slot) => slot.materialIndex === materialIndex && slot.channel === channel)}
              open={isOpen(id, false)}
              onOpenChange={setOpen(id)}
              context={context}
            />
          );
        })}
      {card !== null && <TextureOverlayCard title={card.title} preview={card.preview} onDownload={() => context.downloadOne(card.file)} onClose={() => setCard(null)} />}
    </div>
  );
}
