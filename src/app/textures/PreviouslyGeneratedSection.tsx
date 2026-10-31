import { useState } from 'react';
import type { PictureRecord } from '../../projects/records/pictureRecords';
import { ConfirmDialog, Disclosure, Icon, IconButton } from '../../ui-kit';
import { channelLabel } from './channelLabels';
import { generatedPictureFile } from './downloadPictures';
import { formatMadeAt, generatedPictureName } from './pictureNames';
import { PictureCard } from './PictureCard';
import type { PictureSectionContext } from './pictureSectionContext';

interface PreviouslyGeneratedSectionProps {
  pictures: PictureRecord[]; // newest first: the generated pictures in force nowhere
  open: boolean;
  onOpenChange: (open: boolean) => void;
  context: PictureSectionContext;
}

// Textures R3, R9, R11: the pictures no slot shows. Delete here erases for good, so it asks first.
export function PreviouslyGeneratedSection({ pictures, open, onOpenChange, context }: PreviouslyGeneratedSectionProps): React.JSX.Element {
  const { actions, lockReason } = context;
  const locked = lockReason ?? undefined;
  const [confirming, setConfirming] = useState<string[] | null>(null);
  const empty = pictures.length === 0;

  const confirm = async (): Promise<void> => {
    if (confirming === null) return;
    await actions.deleteMany(confirming);
    setConfirming(null);
  };

  return (
    <>
      <Disclosure
        title="Previously generated"
        tone="previous"
        open={open}
        onOpenChange={onOpenChange}
        keepMounted
        actions={
          <>
            <IconButton
              label="Download all previously generated pictures"
              icon={<Icon name="download" size={16} />}
              disabled={empty}
              disabledReason="Nothing generated yet."
              onClick={() => context.downloadMany(pictures.map((picture) => generatedPictureFile(picture, context.previewOf(picture))), `${context.projectName}-previous.zip`)}
            />
            <IconButton
              label="Delete all previously generated pictures"
              icon={<Icon name="trash" size={16} />}
              disabled={empty || locked !== undefined}
              disabledReason={locked ?? 'Nothing generated yet.'}
              onClick={() => setConfirming(pictures.map((picture) => picture.id))}
            />
          </>
        }
      >
        {empty && <p className="textures-tab__note">Nothing generated yet. Bake a projection.</p>}
        <div className="textures-tab__grid">
          {pictures.map((picture) => {
            const name = generatedPictureName(picture);
            const preview = context.previewOf(picture);
            const file = generatedPictureFile(picture, preview);
            return (
              <PictureCard
                key={picture.id}
                name={name}
                caption={`${channelLabel(picture.channel)} ${picture.width} x ${picture.height} - ${formatMadeAt(picture.createdAt)}`}
                preview={preview}
                unreadable={context.unreadable.has(picture.id)}
                apply={{ label: `Apply ${name}`, ...(locked !== undefined ? { disabledReason: locked } : {}), onClick: () => void actions.apply(picture.id) }}
                download={{ label: `Download ${name}`, onClick: () => context.downloadOne(file) }}
                remove={{ label: `Delete ${name}`, ...(locked !== undefined ? { disabledReason: locked } : {}), onClick: () => setConfirming([picture.id]) }}
                onOpen={() => context.openCard(name, preview, file)}
              />
            );
          })}
        </div>
      </Disclosure>
      <ConfirmDialog
        open={confirming !== null}
        title={confirming !== null && confirming.length > 1 ? `Delete ${confirming.length} pictures?` : 'Delete this picture?'}
        confirmLabel="Delete"
        busy={actions.busy}
        status="Deleting"
        onConfirm={() => void confirm()}
        onCancel={() => setConfirming(null)}
      >
        <p>{confirming !== null && confirming.length > 1 ? `${confirming.length} pictures will be deleted for good.` : 'The picture will be deleted for good.'} This cannot be undone.</p>
      </ConfirmDialog>
    </>
  );
}
