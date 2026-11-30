import { useCallback, useEffect, useRef, useState } from 'react';
import type { UserCameraRecord } from '../../generation';
import type { SetupPreview } from './setupPreview';

/** Renders the pictures of the core cameras (null) or of these user cameras, choosing auxiliary views when asked. It answers its own failures. */
export type TakePictures = (cameras: UserCameraRecord[] | null, signal: AbortSignal, withAux: boolean) => Promise<{ ok: true; value: SetupPreview } | { ok: false; message: string }>;

interface SetupPicturesInput {
  shown: UserCameraRecord[] | null; // the visible tab's cameras: null on Simple; none, and nothing is rendered
  withAux: boolean; // custom-cameras R27: the visible plan wants auxiliary views
  inputs: readonly unknown[]; // whatever else the pictures are drawn from: a change drops what was rendered
  take: TakePictures;
  onSimpleFailure: (message: string) => void;
  onAuxFailure: (message: string) => void; // R27: adding auxiliary views to pictures already shown failed
}

interface RenderedViewsRecord {
  key: string; // the cameras it was rendered for
  inputs: readonly unknown[];
  withAux: boolean; // auxiliary views were chosen with it
  preview: SetupPreview | null;
  problem: string | null;
}

const isSameList = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

/** custom-cameras R19, R27: each tab keeps its last pictures, found again only by the exact cameras they show; they are taken again when auxiliary views are wanted and it has none. */
export function useSetupPictures({ shown, withAux, inputs, take, onSimpleFailure, onAuxFailure }: SetupPicturesInput) {
  const heldInputs = useRef(inputs);
  if (!isSameList(heldInputs.current, inputs)) heldInputs.current = inputs;
  const current = heldInputs.current;
  const [kept, setKept] = useState<{ simple?: RenderedViewsRecord; custom?: RenderedViewsRecord }>({});
  const latest = useRef({ kept, take, onSimpleFailure, onAuxFailure });
  latest.current = { kept, take, onSimpleFailure, onAuxFailure };
  const shownKey = JSON.stringify(shown);

  useEffect(() => {
    const cameras = JSON.parse(shownKey) as UserCameraRecord[] | null;
    if (cameras?.length === 0) return;
    const tab = cameras === null ? 'simple' : 'custom';
    const last = latest.current.kept[tab];
    const held = last?.key === shownKey && last.inputs === current ? last : undefined;
    // R27: pictures serve a plan that wants no more than they have; a failure stands only for the same wish.
    if (held && (held.withAux === withAux || (held.preview !== null && held.withAux))) return;
    const controller = new AbortController();
    void latest.current.take(cameras, controller.signal, withAux).then((result) => {
      if (controller.signal.aborted) return;
      if (!result.ok && held?.preview) return latest.current.onAuxFailure(result.message); // R27: those pictures stay
      if (!result.ok && cameras === null) return latest.current.onSimpleFailure(result.message);
      setKept((all) => ({ ...all, [tab]: { key: shownKey, inputs: current, withAux, preview: result.ok ? result.value : null, problem: result.ok ? null : result.message } }));
    });
    return () => controller.abort();
  }, [shownKey, current, withAux]);

  const customOf = useCallback(
    (cameras: UserCameraRecord[]): { preview: SetupPreview | null; problem: string | null } => {
      const entry = kept.custom;
      const matches = entry?.key === JSON.stringify(cameras) && entry.inputs === current && (entry.preview !== null || entry.withAux === withAux); // R27: a failure for another wish is being retaken
      return matches ? { preview: entry.preview, problem: entry.problem } : { preview: null, problem: null };
    },
    [kept.custom, current, withAux],
  );
  const simple = kept.simple?.inputs === current ? kept.simple.preview : null;
  return { simple, customOf };
}
