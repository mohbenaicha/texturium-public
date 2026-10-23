import { useEffect, useRef } from 'react';
import type { ProjectionSession } from '../../projection/engine';
import type { Viewport } from '../../viewport';

export interface ContextRebuildInput {
  viewport: Pick<Viewport, 'on'> | null;
  session: Pick<ProjectionSession, 'rebuild'> | null; // the open set's session; null with no set open
  paused: boolean; // the set is being left: a restore is remembered, and acted on only if the set is still open when this ends
  onError(message: string): void;
}

const REBUILD_FAILED = 'The graphics could not be rebuilt.';

/**
 * Viewport R23: when the graphics context comes back while a set is open, rebuilds that set's session (engine R38). A failure is reported, not thrown.
 * A restore that comes while paused (the set is being left) waits: if the leave fails and the set stays open, it is rebuilt then.
 */
export function useContextRebuild({ viewport, session, paused, onError }: ContextRebuildInput): void {
  const latestOnError = useRef(onError);
  latestOnError.current = onError;
  const isPaused = useRef(paused);
  isPaused.current = paused;
  const missedRestore = useRef(false);
  const rebuildMissed = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (viewport === null || session === null) return;
    let active = true; // a result that arrives after the set was left or the view closed is not reported
    const report = (message: string): void => {
      if (active) latestOnError.current(message);
    };
    const rebuild = (): void => {
      try {
        session.rebuild().then((result) => {
          if (!result.ok) report(result.error.message);
        }, () => report(REBUILD_FAILED));
      } catch {
        report(REBUILD_FAILED);
      }
    };
    const stopListening = viewport.on('context-restored', () => {
      if (isPaused.current) missedRestore.current = true;
      else rebuild();
    });
    rebuildMissed.current = () => {
      if (!missedRestore.current) return;
      missedRestore.current = false;
      rebuild();
    };
    return () => {
      active = false;
      missedRestore.current = false;
      rebuildMissed.current = () => undefined;
      stopListening();
    };
  }, [viewport, session]);

  useEffect(() => {
    if (!paused) rebuildMissed.current();
  }, [paused]);
}
