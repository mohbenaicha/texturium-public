import { ImageViewer } from '../../ui-kit';
import type { PicturePreview } from './usePicturePreviews';
import { useTextureUrl } from './useTextureUrl';

interface TextureOverlayCardProps {
  title: string; // "Body - Albedo" for a model picture, "albedo - 2026-10-26 10:05" for a generated one
  preview: PicturePreview;
  onDownload?: () => void; // what Download at the top right saves
  onClose: () => void;
}

// One picture shown large in the shared image viewer (viewport-layout R33), with its size and colour space.
export function TextureOverlayCard({ title, preview, onDownload, onClose }: TextureOverlayCardProps): React.JSX.Element {
  const { url, failed } = useTextureUrl(preview);
  const details = [...(preview.shows === undefined ? [] : [preview.shows]), `Size: ${preview.width} x ${preview.height}`, `Colour space: ${preview.colorSpace === 'srgb' ? 'sRGB' : 'Linear'}`];
  return <ImageViewer title={title} src={url} failed={failed} details={details} {...(onDownload ? { onDownload, downloadLabel: `Download ${title}` } : {})} onClose={onClose} />;
}
