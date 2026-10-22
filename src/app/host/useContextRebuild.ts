import { useEffect, useRef } from 'react';
import type { ProjectionSession } from '../../projection/engine';
import type { Viewport } from '../../viewport';

export interface ContextRebuildInput {
  viewport: Pick<Viewport, 'on'> | null;
  session: Pick<ProjectionSession, 'rebuild'> | null; // the open set's session; null with no set open
  onError(message: string): void;
}

const REBUILD_FAILED = 'The graphics could not be rebuilt.';

/** Viewport R23: when the graphics context comes back while a set is open, rebuilds that set's session (engine R38). A failure is reported, not thrown. */
export function useContextRebuild({ viewport, session, onError }: ContextRebuildInput): void {
  const latestOnError = useRef(onError);
  latestOnError.current = onError;

  useEffect(() => {
    if (viewport === null || session === null) return;
    let active = true; // a result that arrives after the set was left or the view closed is not reported
    const report = (message: string): void => {
      if (active) latestOnError.current(message);
    };
    const stopListening = viewport.on('context-restored', () => {
      session.rebuild().then((result) => {
        if (!result.ok) report(result.error.message);
      }, () => report(REBUILD_FAILED));
    });
    return () => {
      active = false;
      stopListening();
    };
  }, [viewport, session]);
}
