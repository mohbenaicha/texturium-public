import { isKeyboardClaimedBy } from './isKeyboardClaimedBy';

// R23: releasing Alt on its own would put focus on the browser's menu bar after an Alt drag; the app prevents that default.
export function attachAltMenuGuard(target: EventTarget): () => void {
  const onKeyUp = (event: Event): void => {
    if ((event as KeyboardEvent).key !== 'Alt' || isKeyboardClaimedBy(event.target)) return;
    event.preventDefault();
  };
  target.addEventListener('keyup', onKeyUp);
  return () => target.removeEventListener('keyup', onKeyUp);
}
