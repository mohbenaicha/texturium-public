import { useEffect, useRef } from 'react';

/** What a component that owns something the tour may show (a popover, a dialog) offers the tour (tutorial R4). */
export interface RevealHandlers {
  open: () => void;
  close: () => void | Promise<void>;
  isReady?: () => boolean; // false while what was opened is still coming up (app/tutorial R6)
}

const owners = new Map<string, { current: RevealHandlers }>();

/** Opens what is registered under `id`; false when nobody (not yet mounted) owns it. */
export function openReveal(id: string): boolean {
  const owner = owners.get(id);
  if (owner === undefined) return false;
  owner.current.open();
  return true;
}

/** Closes it; a promise when the owner's close takes a while (app/tutorial R7). */
export function closeReveal(id: string): void | Promise<void> {
  return owners.get(id)?.current.close();
}

/** True once what `id` opened is up. An owner without `isReady` is ready at once; an id nobody owns is not. */
export function isRevealReady(id: string): boolean {
  const owner = owners.get(id);
  return owner !== undefined && (owner.current.isReady?.() ?? true);
}

/** The owner registers while mounted, so the tour can open and close its popover or dialog; the newest handlers are always the ones called. */
export function useRevealOnTour(id: string, handlers: RevealHandlers): void {
  const latest = useRef(handlers);
  latest.current = handlers;
  useEffect(() => {
    owners.set(id, latest);
    return () => {
      if (owners.get(id) === latest) owners.delete(id);
    };
  }, [id]);
}
