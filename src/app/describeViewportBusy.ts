import type { UnwrapState } from '../generation';

interface ViewportBusy {
  label: string;
  progress?: number; // a fraction 0 to 1
}

// What the viewport's loading overlay says: the model being read or shown first, then an unwrap's progress. null when nothing is happening.
export function describeViewportBusy(modelLoading: boolean, unwrap: UnwrapState): ViewportBusy | null {
  if (modelLoading) return { label: 'Loading model' };
  if (unwrap.status === 'running') return { label: 'Generating UVs', progress: unwrap.fraction };
  return null;
}
