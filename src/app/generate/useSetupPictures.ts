import { useCallback, useEffect, useRef, useState } from 'react';
import type { UserCameraRecord } from '../../generation';
import type { SetupPreview } from './setupPreview';

/** Renders the pictures of the core cameras (null) or of these user cameras. It answers its own failures. */
export type TakePictures = (cameras: UserCameraRecord[] | null, signal: AbortSignal) => Promise<{ ok: true; value: SetupPreview } | { ok: false; message: string }>;

interface SetupPicturesInput {
  shown: UserCameraRecord[] | null; // the visible tab's cameras: null on Simple; none, and nothing is rendered
  inputs: readonly unknown[]; // whatever else the pictures are drawn from: a change drops what was rendered
  take: TakePictures;
  onSimpleFailure: (message: string) => void;
}

interface RenderedViewsRecord {
  key: string; // the cameras it was rendered for
  inputs: readonly unknown[];
  preview: SetupPreview | null;
  problem: string | null;
}

const isSameList = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

/** custom-cameras R19: each tab keeps its last pictures, found again only by the exact cameras they show. */
export function useSetupPictures({ shown, inputs, take, onSimpleFailure }: SetupPicturesInput) {
  const heldInputs = useRef(inputs);
  if (!isSameList(heldInputs.current, inputs)) heldInputs.current = inputs;
  const current = heldInputs.current;
  const [kept, setKept] = useState<{ simple?: RenderedViewsRecord; custom?: RenderedViewsRecord }>({});
  const latest = useRef({ kept, take, onSimpleFailure });
  latest.current = { kept, take, onSimpleFailure };
  const shownKey = JSON.stringify(shown);

  useEffect(() => {
    const cameras = JSON.parse(shownKey) as UserCameraRecord[] | null;
    if (cameras?.length === 0) return;
    const tab = cameras === null ? 'simple' : 'custom';
    const last = latest.current.kept[tab];
    if (last?.key === shownKey && last.inputs === current) return;
    const controller = new AbortController();
    void latest.current.take(cameras, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (!result.ok && cameras === null) return latest.current.onSimpleFailure(result.message);
      setKept((all) => ({ ...all, [tab]: { key: shownKey, inputs: current, preview: result.ok ? result.value : null, problem: result.ok ? null : result.message } }));
    });
    return () => controller.abort();
  }, [shownKey, current]);

  const customOf = useCallback(
    (cameras: UserCameraRecord[]): { preview: SetupPreview | null; problem: string | null } => {
      const entry = kept.custom;
      const matches = entry?.key === JSON.stringify(cameras) && entry.inputs === current;
      return matches ? { preview: entry.preview, problem: entry.problem } : { preview: null, problem: null };
    },
    [kept.custom, current],
  );
  const simple = kept.simple?.inputs === current ? kept.simple.preview : null;
  return { simple, customOf };
}
