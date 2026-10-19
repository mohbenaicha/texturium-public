import { Disclosure } from '../../ui-kit';
import { TEXTURE_CHANNELS } from './channelLabels';
import type { MaterialGroup } from './groupTexturesByMaterial';
import { TexturePreview } from './TexturePreview';

export interface MaterialSectionProps {
  group: MaterialGroup;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenTexture: (index: number) => void;
}

// One material: a heading that opens a 2x2 grid of its four pictures. Pictures are only decoded while the section is open.
export function MaterialSection({ group, open, onOpenChange, onOpenTexture }: MaterialSectionProps): React.JSX.Element {
  return (
    <Disclosure title={group.materialName} open={open} onOpenChange={onOpenChange}>
      <div className="textures-tab__grid">
        {TEXTURE_CHANNELS.map((channel) => {
          const entry = group.entries.find((candidate) => candidate.info.channel === channel);
          return <TexturePreview key={channel} channel={channel} materialName={group.materialName} info={entry?.info} onOpen={() => entry && onOpenTexture(entry.index)} />;
        })}
      </div>
    </Disclosure>
  );
}
