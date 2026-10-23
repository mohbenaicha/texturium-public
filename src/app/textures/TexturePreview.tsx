import type { ModelTextureRecord, TextureChannel } from '../../viewport';
import { channelLabel } from './channelLabels';
import { useTextureUrl } from './useTextureUrl';

export interface TexturePreviewProps {
  channel: TextureChannel;
  materialName: string;
  info: ModelTextureRecord | undefined; // undefined: the material has no picture for this channel
  onOpen: () => void;
}

// One cell of a material section: the small picture (a button that opens the card) and its size, or "none".
export function TexturePreview({ channel, materialName, info, onOpen }: TexturePreviewProps): React.JSX.Element {
  const { url, failed } = useTextureUrl(info);
  const label = channelLabel(channel);
  return (
    <div className="textures-tab__cell">
      {info === undefined ? (
        <div className="textures-tab__picture" data-empty="" />
      ) : (
        <button type="button" className="textures-tab__picture" aria-label={`Open ${label} of ${materialName}`} onClick={onOpen}>
          {url !== null && <img src={url} alt="" />}
          {failed && <span className="textures-tab__failed">Preview unavailable</span>}
        </button>
      )}
      <span className="textures-tab__caption" data-testid="texture-caption">
        {info === undefined ? `${label} none` : `${label} ${info.width} x ${info.height}`}
      </span>
    </div>
  );
}
