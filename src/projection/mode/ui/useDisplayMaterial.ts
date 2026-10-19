import { useEffect } from 'react';
import type { Viewport } from '../../../viewport';
import type { ModeSession } from '../modeSession';

// R26: the viewport shows the session's current display material (the blend, or the debug view) from entry on, follows every state-changed, and is cleared on unmount.
export function useDisplayMaterial(session: Pick<ModeSession, 'displayMaterial' | 'on'>, viewport: Pick<Viewport, 'setProjectionMaterial'>): void {
  useEffect(() => {
    viewport.setProjectionMaterial(session.displayMaterial);
    const stop = session.on('state-changed', () => viewport.setProjectionMaterial(session.displayMaterial));
    return () => {
      stop();
      viewport.setProjectionMaterial(null);
    };
  }, [session, viewport]);
}
