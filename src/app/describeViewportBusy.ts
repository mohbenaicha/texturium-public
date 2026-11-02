import type { UnwrapState } from '../generation';

interface ViewportBusy {
  label: string;
  progress?: number; // a fraction 0 to 1
}

// What the viewport's loading overlay says: the model being read or shown first, then an unwrap's progress, then a projection set being built
// (`projecting` is the engine's fraction, 0 when it has none yet, or null when no set is being built). null when nothing is happening.
export function describeViewportBusy(modelLoading: boolean, unwrap: UnwrapState, projecting: number | null = null): ViewportBusy | null {
  if (modelLoading) return { label: 'Loading model' };
  if (unwrap.status === 'running') return { label: 'Generating UVs', progress: unwrap.fraction };
  if (projecting !== null) return { label: 'Projecting', progress: projecting };
  return null;
}
