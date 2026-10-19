import { useEffect, useState } from 'react';
import { watchPixelRatio } from '../../viewport';

// The screen's pixel ratio now, kept current when it changes (another monitor, browser zoom).
export function useDevicePixelRatio(): number {
  const [ratio, setRatio] = useState(() => window.devicePixelRatio || 1);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    setRatio(window.devicePixelRatio || 1);
    return watchPixelRatio((next) => setRatio(next || 1));
  }, []);
  return ratio;
}
