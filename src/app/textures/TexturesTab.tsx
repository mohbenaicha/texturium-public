import { useState } from 'react';
import type { ModelTextureRecord } from '../../viewport';
import { groupTexturesByMaterial } from './groupTexturesByMaterial';
import { MaterialSection } from './MaterialSection';
import { TextureOverlayCard } from './TextureOverlayCard';
import './TexturesTab.css';

export interface TexturesTabProps {
  textures: ModelTextureRecord[] | null; // null: no model is shown
  openIndex: number | null; // the picture shown large, as an index into `textures`
  onOpen: (index: number) => void;
  onClose: () => void;
}

// The Textures tab: a section per material with its pictures, and the large card for the one that was clicked.
export function TexturesTab({ textures, openIndex, onOpen, onClose }: TexturesTabProps): React.JSX.Element {
  const [toggled, setToggled] = useState<Record<number, boolean>>({});
  if (textures === null) return <p className="textures-tab__note">No model loaded.</p>;
  if (textures.length === 0) return <p className="textures-tab__note">This model has no textures.</p>;

  const enlarged = openIndex === null ? undefined : textures[openIndex];
  return (
    <div className="textures-tab">
      {groupTexturesByMaterial(textures).map((group, position) => (
        <MaterialSection
          key={group.entries[0]!.index}
          group={group}
          open={toggled[position] ?? position === 0}
          onOpenChange={(open) => setToggled((current) => ({ ...current, [position]: open }))}
          onOpenTexture={onOpen}
        />
      ))}
      {enlarged !== undefined && <TextureOverlayCard info={enlarged} onClose={onClose} />}
    </div>
  );
}
