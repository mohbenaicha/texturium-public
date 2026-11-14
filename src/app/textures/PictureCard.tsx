import { useState } from 'react';
import { Tooltip, useDisclosureOpen } from '../../ui-kit';
import { PictureButtons, type PictureAction } from './PictureButtons';
import type { PicturePreview } from './usePicturePreviews';
import { useTextureUrl } from './useTextureUrl';

interface PictureCardProps {
  name: string; // what the buttons and the open button call the picture
  caption: string;
  preview: PicturePreview;
  unreadable?: boolean; // the project's slot for it could not be shown (textures R13)
  apply?: PictureAction;
  download?: PictureAction;
  remove?: PictureAction;
  onOpen: () => void;
}

// A picture of the Materials tab: the small picture (a button that opens the card), the buttons over its top-right corner, and its caption over its bottom (all three in the frame; the buttons and caption show on hover or focus).
export function PictureCard({ name, caption, preview, unreadable = false, apply, download, remove, onOpen }: PictureCardProps): React.JSX.Element {
  const sectionOpen = useDisclosureOpen();
  const [wasShown, setWasShown] = useState(sectionOpen);
  if (sectionOpen && !wasShown) setWasShown(true);
  const { url, failed } = useTextureUrl(wasShown ? preview : undefined, 'thumbnail'); // a card that arrives in a closed section reads nothing until the section is opened (textures R20)
  return (
    <div className="textures-tab__cell">
      <div className="textures-tab__frame">
        <button type="button" className="textures-tab__picture" aria-label={`Open ${name}`} onClick={onOpen}>
          {url !== null && <img src={url} alt="" />}
          {failed && <span className="textures-tab__failed">Preview unavailable</span>}
        </button>
        <Tooltip heading={caption} text="">
          <span className="textures-tab__caption" data-testid="texture-caption">
            {caption}
          </span>
        </Tooltip>
        <PictureButtons {...(apply ? { apply } : {})} {...(download ? { download } : {})} {...(remove ? { remove } : {})} />
      </div>
      {unreadable && <span className="textures-tab__problem">This picture could not be read.</span>}
    </div>
  );
}
