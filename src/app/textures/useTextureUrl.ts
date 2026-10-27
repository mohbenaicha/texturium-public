import { useEffect, useState } from 'react';
import type { PicturePreview } from './usePicturePreviews';

interface TextureUrlState {
  url: string | null;
  failed: boolean;
}

// Decodes one picture into an address an <img> can show: the kept thumbnail for the grid, the full-size picture (or its channel) for the enlarged card. Nothing is decoded until a picture is given; the address is released when it changes or the caller goes away.
export function useTextureUrl(info: PicturePreview | undefined, size: 'thumbnail' | 'full' = 'full'): TextureUrlState {
  const [state, setState] = useState<TextureUrlState>({ url: null, failed: false });

  useEffect(() => {
    if (info === undefined) return undefined;
    let cancelled = false;
    let url: string | null = null;
    setState({ url: null, failed: false });
    (size === 'thumbnail' ? info.thumbnail : (info.preview ?? info.bytes))().then(
      (blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setState({ url, failed: false });
      },
      () => {
        if (!cancelled) setState({ url: null, failed: true });
      },
    );
    return () => {
      cancelled = true;
      if (url !== null) URL.revokeObjectURL(url);
    };
  }, [info, size]);

  return state;
}
