import { useEffect, useState } from 'react';
import type { ModelTextureRecord } from '../../viewport';

export interface TextureUrlState {
  url: string | null;
  failed: boolean;
}

// Decodes one picture into an address an <img> can show. Nothing is decoded until a picture is given; the address is released when it changes or the caller goes away.
export function useTextureUrl(info: ModelTextureRecord | undefined): TextureUrlState {
  const [state, setState] = useState<TextureUrlState>({ url: null, failed: false });

  useEffect(() => {
    if (info === undefined) return undefined;
    let cancelled = false;
    let url: string | null = null;
    setState({ url: null, failed: false });
    info.bytes().then(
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
  }, [info]);

  return state;
}
