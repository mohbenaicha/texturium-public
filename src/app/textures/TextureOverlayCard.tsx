import { Button, Dialog } from '../../ui-kit';
import type { PicturePreview } from './usePicturePreviews';
import { useTextureUrl } from './useTextureUrl';

interface TextureOverlayCardProps {
  title: string; // "Body - Albedo" for a model picture, "albedo - 2026-10-26 10:05" for a generated one
  preview: PicturePreview;
  onClose: () => void;
}

// One picture shown large, with its size and colour space.
export function TextureOverlayCard({ title, preview, onClose }: TextureOverlayCardProps): React.JSX.Element {
  const { url, failed } = useTextureUrl(preview);
  return (
    <Dialog open title={title} onClose={onClose} actions={<Button onClick={onClose}>Close</Button>}>
      <div className="textures-tab__enlarged">
        {url !== null && <img src={url} alt={title} />}
        {failed && <span className="textures-tab__failed">Preview unavailable</span>}
      </div>
      {preview.shows !== undefined && <span>{preview.shows}</span>}
      <span>Size: {preview.width} x {preview.height}</span>
      <span>Colour space: {preview.colorSpace === 'srgb' ? 'sRGB' : 'Linear'}</span>
    </Dialog>
  );
}
