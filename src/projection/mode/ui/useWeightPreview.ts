import { useCallback, useEffect, useRef, useState } from 'react';
import type { ModeSession } from '../modeSession';
import { createWeightPreviewLoader, type WeightPreviewLoader } from './weightPreviewLoader';

type PreviewSession = Pick<ModeSession, 'getSnapshot' | 'weightRevision' | 'layerWeightPreview'>;

export interface WeightPreviews {
  shown: ReadonlyMap<number, ImageBitmap>; // the weight pictures to lay over the cards that are hovered now
  hover(layer: number): void;
  leave(layer: number): void;
}

// R36, R37: one weight-preview loader for the life of the tab; it is disposed (every held bitmap closed) when the tab goes.
export function useWeightPreview(session: PreviewSession): WeightPreviews {
  const loader = useRef<WeightPreviewLoader | null>(null);
  const [shown, setShown] = useState<ReadonlyMap<number, ImageBitmap>>(() => new Map());

  useEffect(() => {
    const created = createWeightPreviewLoader({ session });
    loader.current = created;
    return () => {
      created.dispose();
      loader.current = null;
    };
  }, [session]);

  const hover = useCallback((layer: number): void => {
    loader.current?.hover(layer, (bitmap) => setShown((previous) => new Map(previous).set(layer, bitmap)));
  }, []);

  const leave = useCallback((layer: number): void => {
    loader.current?.leave(layer);
    setShown((previous) => {
      if (!previous.has(layer)) return previous;
      const next = new Map(previous);
      next.delete(layer);
      return next;
    });
  }, []);

  return { shown, hover, leave };
}
