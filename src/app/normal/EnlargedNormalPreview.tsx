import { useEffect, useState } from 'react';
import type { PixelPicture } from '../../generation/normal/uprightTypes';
import { useObjectUrl } from '../../generation/ui/useObjectUrl';
import { ImageViewer, saveBlobAsFile } from '../../ui-kit';

interface EnlargedNormalPreviewProps {
  picture: PixelPicture; // the picture as it was at the click: the viewer is a still, later jobs do not change it
  encodePng: (picture: PixelPicture) => Promise<Blob>;
  onClose: () => void;
}

/** normal-reauthor R3: the large viewer for the panel's preview. It encodes the picture once, shows it, and lets the person download it. */
export function EnlargedNormalPreview({ picture, encodePng, onClose }: EnlargedNormalPreviewProps): React.JSX.Element {
  const [file, setFile] = useState<Blob | null>(null);
  const [failed, setFailed] = useState(false);
  const url = useObjectUrl(file);

  useEffect(() => {
    let current = true;
    encodePng(picture).then(
      (encoded) => current && setFile(encoded),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [picture, encodePng]);

  return (
    <ImageViewer
      title="Normal map"
      src={url}
      failed={failed}
      downloadLabel="Download normal map"
      {...(file === null ? {} : { onDownload: () => saveBlobAsFile(file, 'normal-map.png') })}
      onClose={onClose}
    />
  );
}
