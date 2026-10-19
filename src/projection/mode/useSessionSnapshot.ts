import { useCallback, useSyncExternalStore } from 'react';
import type { SessionSnapshot } from '../engine';
import type { ModeSession } from './modeSession';

// R26, R28: the session's cached snapshot as React state. The engine returns the same object until a value changes, so a component
// re-renders once per announced change and never per pointer move.
export function useSessionSnapshot(session: Pick<ModeSession, 'getSnapshot' | 'on'>): SessionSnapshot {
  const subscribe = useCallback((notify: () => void) => session.on('state-changed', notify), [session]);
  const read = useCallback(() => session.getSnapshot(), [session]);
  return useSyncExternalStore(subscribe, read);
}
