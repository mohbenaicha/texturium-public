import { useEffect, useState } from 'react';
import type { ProgressUpdate } from '../../engine';
import type { ModeSession } from '../modeSession';
import { useSessionSnapshot } from '../useSessionSnapshot';

// R28, R29: the engine's latest progress while it rebuilds after a lost context or bakes; nothing at other times, and nothing carried over to the next job.
export function useSessionProgress(session: Pick<ModeSession, 'getSnapshot' | 'on'>): ProgressUpdate | null {
  const phase = useSessionSnapshot(session).phase;
  const busy = phase === 'rebuilding' || phase === 'baking';
  const [progress, setProgress] = useState<ProgressUpdate | null>(null);

  useEffect(() => {
    if (!busy) setProgress(null);
  }, [busy]);

  useEffect(
    () =>
      session.on('progress', (update) => {
        const now = session.getSnapshot().phase;
        if (now === 'rebuilding' || now === 'baking') setProgress(update);
      }),
    [session],
  );

  return busy ? progress : null;
}
