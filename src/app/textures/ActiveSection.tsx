import type { PictureRecord, SlotRecord } from '../../projects/records/pictureRecords';
import { Disclosure, Icon, IconButton } from '../../ui-kit';
import type { ModelMaterialRecord } from '../../viewport';
import { channelLabel } from './channelLabels';
import { isAppliedEverywhere, type ActiveEntry, type ActiveGroup } from './describePictures';
import type { PictureFile } from './downloadPictures';
import { formatMadeAt, generatedFileName, generatedPictureName, originalFileName, originalPictureName } from './pictureNames';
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

// An original roughness or metal picture is the grey channel picture the section shows, not the packed file (textures R8).
const originalFile = (entry: Extract<ActiveEntry, { source: 'original' }>, materialName: string): PictureFile => ({
  name: originalFileName(materialName, entry.channel),
  read: entry.original.preview ?? entry.original.bytes,
});

// The pictures in force, one group per material (textures R2, R10).
export function ActiveSection({ groups, slots, materials, hasModel, open, onOpenChange, context }: ActiveSectionProps): React.JSX.Element {
  const { actions, lockReason } = context;
  const locked = lockReason ?? undefined;
  const generated = new Map<string, PictureRecord>();
  for (const group of groups) for (const entry of group.entries) if (entry.source === 'generated') generated.set(entry.picture.id, entry.picture);
  const hasOverride = generated.size > 0;

  const downloadAll = (): void => {
    const files: PictureFile[] = [];
    for (const group of groups) for (const entry of group.entries) if (entry.source === 'original') files.push(originalFile(entry, group.materialName));
    for (const picture of generated.values()) files.push({ name: generatedFileName(picture), read: context.previewOf(picture).bytes });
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
          <IconButton label="Download all active pictures" icon={<Icon name="download" size={16} />} disabled={groups.length === 0} disabledReason="Nothing is in use." onClick={downloadAll} />
          <IconButton
            label="Delete all active pictures"
            icon={<Icon name="trash" size={16} />}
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
          <h3 className="textures-tab__group-title">{group.materialName}</h3>
          <div className="textures-tab__grid">
            {group.entries.map((entry) => {
              const label = channelLabel(entry.channel);
              if (entry.source === 'original') {
                const name = originalPictureName(group.materialName, entry.channel);
                const { original } = entry;
                return (
                  <PictureCard
                    key={entry.channel}
                    name={name}
                    caption={`${label} ${original.width} x ${original.height} - Original`}
                    preview={original}
                    apply={{ label: `Apply ${name}`, disabledReason: 'Already in use.', onClick: () => undefined }}
                    download={{ label: `Download ${name}`, onClick: () => context.downloadOne(originalFile(entry, group.materialName)) }}
                    remove={{ label: `Delete ${name}`, disabledReason: 'Part of the model.', onClick: () => undefined }}
                    onOpen={() => context.openCard(`${group.materialName} - ${label}`, original)}
                  />
                );
              }
              const { picture } = entry;
              const name = generatedPictureName(picture);
              const preview = context.previewOf(picture);
              const applied = isAppliedEverywhere({ kind: 'generated', picture }, slots, materials);
              return (
                <PictureCard
                  key={entry.channel}
                  name={name}
                  caption={`${label} ${picture.width} x ${picture.height} - ${formatMadeAt(picture.createdAt)}`}
                  preview={preview}
                  unreadable={context.unreadable.has(picture.id)}
                  apply={{ label: `Apply ${name}`, ...(locked !== undefined ? { disabledReason: locked } : applied ? { disabledReason: 'Already in use.' } : {}), onClick: () => void actions.apply(picture.id) }}
                  download={{ label: `Download ${name}`, onClick: () => context.downloadOne({ name: generatedFileName(picture), read: preview.bytes }) }}
                  remove={{ label: `Remove ${name} from the model`, ...(locked !== undefined ? { disabledReason: locked } : {}), onClick: () => void actions.takeOff(picture.id) }}
                  onOpen={() => context.openCard(name, preview)}
                />
              );
            })}
          </div>
        </div>
      ))}
    </Disclosure>
  );
}
