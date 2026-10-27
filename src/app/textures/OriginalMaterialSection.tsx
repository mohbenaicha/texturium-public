import { Disclosure } from '../../ui-kit';
import { channelLabel, TEXTURE_CHANNELS } from './channelLabels';
import type { MaterialGroup } from './groupTexturesByMaterial';
import { originalPictureName } from './pictureNames';
import { PictureCard } from './PictureCard';
import type { PictureSectionContext } from './pictureSectionContext';
import type { PictureChannel } from '../../projects/records/pictureRecords';

interface OriginalMaterialSectionProps {
  group: MaterialGroup;
  overridden: (materialIndex: number, channel: PictureChannel) => boolean; // a generated picture is in force in that slot
  open: boolean;
  onOpenChange: (open: boolean) => void;
  context: PictureSectionContext;
}

// Textures R4: one material's own pictures. Apply puts a picture back in force; there is no Download or Delete here (it is part of the model).
export function OriginalMaterialSection({ group, overridden, open, onOpenChange, context }: OriginalMaterialSectionProps): React.JSX.Element {
  const locked = context.lockReason ?? undefined;
  return (
    <Disclosure title={`Original ${group.materialName}`} open={open} onOpenChange={onOpenChange} keepMounted>
      <div className="textures-tab__grid">
        {TEXTURE_CHANNELS.flatMap((channel) => {
          const entry = group.entries.find((candidate) => candidate.info.channel === channel);
          if (entry === undefined) return [];
          const { info } = entry;
          const name = originalPictureName(group.materialName, channel);
          const caption = `${channelLabel(channel)} ${info.width} x ${info.height}`;
          const openCard = (): void => context.openCard(`${group.materialName} - ${channelLabel(channel)}`, info);
          if (channel === 'occlusion') return [<PictureCard key={channel} name={name} caption={caption} preview={info} onOpen={openCard} />]; // it has no slot
          const slotChannel: PictureChannel = channel; // occlusion was returned above
          const reason = locked ?? (overridden(info.materialIndex, slotChannel) ? undefined : 'Already in use.');
          return [
            <PictureCard
              key={channel}
              name={name}
              caption={caption}
              preview={info}
              apply={{ label: `Apply ${name}`, ...(reason === undefined ? {} : { disabledReason: reason }), onClick: () => void context.actions.applyOriginal(info.materialIndex, slotChannel) }}
              onOpen={openCard}
            />,
          ];
        })}
      </div>
    </Disclosure>
  );
}
