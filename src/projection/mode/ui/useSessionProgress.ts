import { useEffect, useState } from 'react';
import type { ProgressUpdate } from '../../engine';
import type { ModeSession } from '../modeSession';
import { useSessionSnapshot } from '../useSessionSnapshot';

type SessionLike = Pick<ModeSession, 'getSnapshot' | 'on'>;

// R28, R29: the engine's latest progress while it rebuilds after a lost context or bakes; nothing at other times, nothing carried over to the next
// job (a change of phase, or a different session, forgets it), and nothing from another session.
export function useSessionProgress(session: SessionLike): ProgressUpdate | null {
  const phase = useSessionSnapshot(session).phase;
  const busy = phase === 'rebuilding' || phase === 'baking';
  const [latest, setLatest] = useState<{ session: SessionLike; update: ProgressUpdate } | null>(null);

  useEffect(() => {
    let lastPhase = session.getSnapshot().phase;
    const offProgress = session.on('progress', (update) => {
      const now = session.getSnapshot().phase;
      if (now === 'rebuilding' || now === 'baking') setLatest({ session, update });
    });
    const offState = session.on('state-changed', (snapshot) => {
      if (snapshot.phase === lastPhase) return;
      lastPhase = snapshot.phase;
      setLatest(null);
    });
    return () => {
      offProgress();
      offState();
    };
  }, [session]);

  return busy && latest !== null && latest.session === session ? latest.update : null;
}
