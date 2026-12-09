import { useCallback, useEffect, useRef, useState } from 'react';
import type { CustomPlanRecord } from '../../custom/planTypes';

type AuxPreviewAsker = (plan: CustomPlanRecord) => Promise<{ ok: true; value: Blob } | { ok: false; error: string }>;

interface AuxPreview {
  busy: boolean; // the picture is being made
  picture: Blob | null; // the made picture, open in the viewer
  message: string | null; // why the last attempt failed
  show: (plan: CustomPlanRecord) => Promise<void>;
  close: () => void;
}

// Custom R51, custom-cameras R20: the state of the aux card's Preview atlas button: busy while the host makes the picture, then the picture for the viewer or the failure message,
// both only for as long as the plan they were made for stays the visible one (null: none is, as while a camera is placed).
export function useAuxPreview(ask: AuxPreviewAsker | undefined, visible: CustomPlanRecord | null): AuxPreview {
  const [busy, setBusy] = useState(false);
  const [picture, setPicture] = useState<Blob | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [shownFor, setShownFor] = useState(visible);
  if (shownFor !== visible) {
    setShownFor(visible);
    setPicture(null);
    setMessage(null);
  }
  const changes = useRef(0); // how often the visible plan changed: an answer asked for before the last change is stale
  useEffect(() => { changes.current += 1; }, [visible]);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const show = useCallback(async (plan: CustomPlanRecord): Promise<void> => {
    if (ask === undefined || busy) return;
    setBusy(true);
    setMessage(null);
    const askedAt = changes.current;
    const outcome = await ask(plan);
    if (!mounted.current) return;
    setBusy(false);
    if (changes.current !== askedAt) return;
    if (outcome.ok) setPicture(outcome.value);
    else setMessage(outcome.error);
  }, [ask, busy]);

  return { busy, picture, message, show, close: () => setPicture(null) };
}
