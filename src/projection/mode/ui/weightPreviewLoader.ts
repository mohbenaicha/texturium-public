import type { ModeSession } from '../modeSession';

const PREVIEW_PX = 192;
const REST_MS = 150;

export interface WeightPreviewLoader {
  hover(layer: number, onReady: (bitmap: ImageBitmap) => void): void; // the pointer or focus is on this layer's card
  leave(layer: number): void;
  dispose(): void; // cancels the timer and closes every held bitmap
}

interface HeldPreview {
  revision: number; // the session's weightRevision when the bitmap was made
  bitmap: ImageBitmap;
}

interface LoaderOptions {
  session: Pick<ModeSession, 'getSnapshot' | 'weightRevision' | 'layerWeightPreview'>;
  sizePx?: number;
  restMs?: number;
}

// R36, R37: the weight pictures of the Projections tab, made only on request. Nothing runs until a card is hovered; a request is made
// after the pointer has rested on one card (a move to another card cancels it); a held picture is used again when the session's
// weightRevision is the one it was made at (a number comparison, no pixels); one small bitmap is held per layer that was hovered, and all
// of them are closed by dispose().
export function createWeightPreviewLoader({ session, sizePx = PREVIEW_PX, restMs = REST_MS }: LoaderOptions): WeightPreviewLoader {
  const held = new Map<number, HeldPreview>();
  const wanted = new Map<number, (bitmap: ImageBitmap) => void>(); // the cards that are hovered now
  const inFlight = new Set<number>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  const heldFor = (layer: number): HeldPreview | undefined => {
    const preview = held.get(layer);
    return preview?.revision === session.weightRevision ? preview : undefined;
  };

  const cancelTimer = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  async function request(layer: number): Promise<void> {
    if (disposed || inFlight.has(layer) || session.getSnapshot().phase !== 'ready') return;
    const current = heldFor(layer);
    if (current) {
      wanted.get(layer)?.(current.bitmap);
      return;
    }
    const revision = session.weightRevision; // read before the call: a change during it makes the picture stale at the next hover
    inFlight.add(layer);
    const result = await session.layerWeightPreview(layer, sizePx);
    inFlight.delete(layer);
    if (!result.ok) return;
    if (disposed) {
      result.value.close();
      return;
    }
    held.get(layer)?.bitmap.close();
    held.set(layer, { revision, bitmap: result.value });
    wanted.get(layer)?.(result.value);
  }

  return {
    hover(layer, onReady) {
      if (disposed) return;
      cancelTimer();
      wanted.set(layer, onReady);
      const current = heldFor(layer);
      if (current) {
        onReady(current.bitmap);
        return;
      }
      timer = setTimeout(() => {
        timer = undefined;
        void request(layer);
      }, restMs);
    },
    leave(layer) {
      cancelTimer();
      wanted.delete(layer);
    },
    dispose() {
      disposed = true;
      cancelTimer();
      wanted.clear();
      for (const preview of held.values()) preview.bitmap.close();
      held.clear();
    },
  };
}
