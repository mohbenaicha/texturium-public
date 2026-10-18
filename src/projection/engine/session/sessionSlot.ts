// R34: only one projection session is resident at a time. A session claims the slot when it is created and gives it back on dispose.
let holder: symbol | undefined;

// Returns the release function, or undefined when another session holds the slot. Releasing twice, or after a newer session
// has claimed the slot, changes nothing.
export function claimSessionSlot(): (() => void) | undefined {
  if (holder) return undefined;
  const mine = Symbol('session');
  holder = mine;
  return () => {
    if (holder === mine) holder = undefined;
  };
}
