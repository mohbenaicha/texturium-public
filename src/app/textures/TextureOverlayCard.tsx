import { Button, Dialog } from '../../ui-kit';
import type { ModelTextureRecord } from '../../viewport';
import { channelLabel } from './channelLabels';
import { useTextureUrl } from './useTextureUrl';

export interface TextureOverlayCardProps {
  info: ModelTextureRecord;
  onClose: () => void;
}

// One picture shown large, with its material, channel, size and colour space.
export function TextureOverlayCard({ info, onClose }: TextureOverlayCardProps): React.JSX.Element {
  const { url, failed } = useTextureUrl(info);
  const label = channelLabel(info.channel);
  return (
    <Dialog open title={`${info.materialName} - ${label}`} onClose={onClose} actions={<Button onClick={onClose}>Close</Button>}>
      <div className="textures-tab__enlarged">
        {url !== null && <img src={url} alt={`${label} of ${info.materialName}`} />}
        {failed && <span className="textures-tab__failed">Preview unavailable</span>}
      </div>
      <span>Size: {info.width} x {info.height}</span>
      <span>Colour space: {info.colorSpace === 'srgb' ? 'sRGB' : 'Linear'}</span>
    </Dialog>
  );
}
