import type { TourStage, TourStep } from './tourTypes';

export interface RouteTourStageDeps {
  /** The hash of the view a stage name means; null when it cannot be shown (the step then keeps the view it is on). */
  hashFor: (stage: string | undefined) => Promise<string | null>;
  listHash: () => string;
  currentHash: () => string;
  goTo: (hash: string) => void;
  onReturnedToList?: () => Promise<unknown>; // the tour must not leave its project as the one to reopen at the next start
  hasNeed?: (need: string) => boolean; // whether the host has what a step needs (tutorial R23)
  openReveal: (id: string) => boolean;
  closeReveal: (id: string) => void | Promise<void>;
  isRevealReady?: (id: string) => boolean; // an opened reveal that takes a while (app/tutorial R6); ready at once without it
  pollMs?: number;
  revealTimeoutMs?: number; // one budget for all the reveals of a step
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls `attempt` until it reports success, the deadline passes or the move is aborted. */
async function retryUntil(attempt: () => boolean, { pollMs, deadline }: { pollMs: number; deadline: number }, signal: AbortSignal): Promise<boolean> {
  for (;;) {
    if (signal.aborted) return false;
    if (attempt()) return true;
    if (Date.now() >= deadline) return false;
    await wait(pollMs);
  }
}

/**
 * A stage for an app with hash routes (tutorial R4): it goes to a step's view, opens and closes reveals, remembers where the tour started and goes back there at
 * the end. Nothing here throws: a view that cannot be found or a reveal nobody owns leaves the step without it (the tour then shows a centred card, R8).
 */
export function createRouteTourStage(deps: RouteTourStageDeps): TourStage {
  const pollMs = deps.pollMs ?? 50;
  const revealTimeoutMs = deps.revealTimeoutMs ?? 2000;
  let origin: string | null = null;
  let opened = new Set<string>();

  let closing: Promise<void> | null = null; // closes still under way; no move to another view starts before they end (app/tutorial R7)

  const close = (ids: string[]): void => {
    for (const id of ids) {
      opened.delete(id);
      const done = deps.closeReveal(id);
      if (done !== undefined) {
        const both = Promise.all([closing, done.catch(() => undefined)]).then(() => undefined);
        closing = both;
        void both.then(() => {
          if (closing === both) closing = null;
        });
      }
    }
  };

  return {
    async enter(step: TourStep, signal: AbortSignal): Promise<void> {
      if (origin === null) origin = deps.currentHash();
      const hash = await deps.hashFor(step.stage);
      if (signal.aborted) return;
      if (hash !== null && hash !== deps.currentHash()) {
        close([...opened]); // their owners are about to unmount
        if (closing !== null) await closing;
        if (signal.aborted) return;
        deps.goTo(hash);
      }
      const wanted = new Set(step.reveal ?? []);
      close([...opened].filter((id) => !wanted.has(id)));
      if (closing !== null) await closing;
      const budget = { pollMs, deadline: Date.now() + revealTimeoutMs };
      for (const id of wanted) {
        if (!opened.has(id)) {
          if (!(await retryUntil(() => deps.openReveal(id), budget, signal))) continue;
          opened.add(id);
        }
        await retryUntil(() => deps.isRevealReady?.(id) ?? true, budget, signal);
      }
    },

    has: (need: string): boolean => deps.hasNeed?.(need) ?? true,

    async leave(): Promise<void> {
      close([...opened]);
      if (closing !== null) await closing;
      if (origin === null) return;
      const back = origin === '' || origin === '#' || origin === '#/' ? deps.listHash() : origin;
      origin = null;
      if (back !== deps.currentHash()) deps.goTo(back);
      if (back === deps.listHash()) await deps.onReturnedToList?.();
    },
  };
}
