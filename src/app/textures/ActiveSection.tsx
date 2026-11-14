import type { PictureRecord, SlotRecord } from '../../projects/records/pictureRecords';
import { Disclosure, Icon, IconButton, Tooltip } from '../../ui-kit';
import type { ModelMaterialRecord } from '../../viewport';
import { channelLabel } from './channelLabels';
import { isAppliedEverywhere, type ActiveGroup } from './describePictures';
import { generatedPictureFile, originalPictureFile, type PictureFile } from './downloadPictures';
import { formatMadeAt, generatedPictureName, originalPictureName } from './pictureNames';
import { PictureCard } from './PictureCard';
import type { PictureSectionContext } from './pictureSectionContext';

interface ActiveSectionProps {
  groups: ActiveGroup[];
  slots: readonly SlotRecord[]; // the slots that count (textures R17)
  materials: readonly ModelMaterialRecord[];
  hasModel: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  context: PictureSectionContext;
}

// The pictures in force, one group per material (textures R2, R10).
export function ActiveSection({ groups, slots, materials, hasModel, open, onOpenChange, context }: ActiveSectionProps): React.JSX.Element {
  const { actions, lockReason } = context;
  const locked = lockReason ?? undefined;
  const generated = new Map<string, PictureRecord>();
  for (const group of groups) for (const entry of group.entries) if (entry.source === 'generated') generated.set(entry.picture.id, entry.picture);
  const hasOverride = generated.size > 0;

  const downloadAll = (): void => {
    const files: PictureFile[] = [];
    for (const group of groups) for (const entry of group.entries) if (entry.source === 'original') files.push(originalPictureFile(group.materialName, entry.channel, entry.original));
    for (const picture of generated.values()) files.push(generatedPictureFile(picture, context.previewOf(picture)));
    context.downloadMany(files, `${context.projectName}-active.zip`);
  };

  return (
    <Disclosure
      title="Active"
      tone="active"
      open={open}
      onOpenChange={onOpenChange}
      keepMounted
      actions={
        <>
          <IconButton label="Download all active pictures" icon={<Icon name="download" />} disabled={groups.length === 0} disabledReason="Nothing is in use." onClick={downloadAll} />
          <IconButton
            label="Delete all active pictures"
            icon={<Icon name="trash" />}
            disabled={!hasOverride || locked !== undefined}
            disabledReason={locked ?? 'Nothing generated is in use.'}
            onClick={() => void actions.takeOffAll()}
          />
        </>
      }
    >
      {!hasModel && <p className="textures-tab__note">No model loaded.</p>}
      {hasModel && groups.length === 0 && <p className="textures-tab__note">This model has no textures.</p>}
      {groups.map((group) => (
        <div key={group.materialIndex} className="textures-tab__group">
          <Tooltip heading={group.materialName} text=""><h3 className="textures-tab__group-title">{group.materialName}</h3></Tooltip>
          <div className="textures-tab__grid">
            {group.entries.map((entry) => {
              const label = channelLabel(entry.channel);
              if (entry.source === 'original') {
                const name = originalPictureName(group.materialName, entry.channel);
                const { original } = entry;
                const file = originalPictureFile(group.materialName, entry.channel, original);
                return (
                  <PictureCard
                    key={entry.channel}
                    name={name}
                    caption={`${label} ${original.width} x ${original.height} - Original`}
                    preview={original}
                    apply={{ label: `Apply ${name}`, disabledReason: 'Already in use.', onClick: () => undefined }}
                    download={{ label: `Download ${name}`, onClick: () => context.downloadOne(file) }}
                    remove={{ label: `Delete ${name}`, disabledReason: 'Part of the model.', onClick: () => undefined }}
                    onOpen={() => context.openCard(`${group.materialName} - ${label}`, original, file)}
                  />
                );
              }
              const { picture } = entry;
              const name = generatedPictureName(picture);
              const preview = context.previewOf(picture);
              const file = generatedPictureFile(picture, preview);
              const applied = isAppliedEverywhere({ kind: 'generated', picture }, slots, materials);
              return (
                <PictureCard
                  key={entry.channel}
                  name={name}
                  caption={`${label} ${picture.width} x ${picture.height} - ${formatMadeAt(picture.createdAt)}`}
                  preview={preview}
                  unreadable={context.unreadable.has(picture.id)}
                  apply={{ label: `Apply ${name}`, ...(locked !== undefined ? { disabledReason: locked } : applied ? { disabledReason: 'Already in use.' } : {}), onClick: () => void actions.apply(picture.id) }}
                  download={{ label: `Download ${name}`, onClick: () => context.downloadOne(file) }}
                  remove={{ label: `Remove ${name} from the model`, ...(locked !== undefined ? { disabledReason: locked } : {}), onClick: () => void actions.takeOff(picture.id) }}
                  onOpen={() => context.openCard(name, preview, file)}
                />
              );
            })}
          </div>
        </div>
      ))}
    </Disclosure>
  );
}
