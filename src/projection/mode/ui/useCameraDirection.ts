import { useEffect, useState } from 'react';
import type { ViewportHandle } from '../../../viewport';
import type { Direction } from '../input/pickClosestLayer';

// R18: the way the viewport camera looks, as the viewport last reported it (once per frame while it moves); null until the first report.
export function useCameraDirection(handle: Pick<ViewportHandle, 'onCameraChange'>): Direction | null {
  const [direction, setDirection] = useState<Direction | null>(null);
  useEffect(() => handle.onCameraChange((viewDirection) => setDirection({ x: viewDirection.x, y: viewDirection.y, z: viewDirection.z })), [handle]);
  return direction;
}
