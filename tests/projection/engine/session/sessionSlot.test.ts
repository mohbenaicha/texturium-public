import { describe, expect, it } from 'vitest';
import { claimSessionSlot } from '../../../../src/projection/engine/session/sessionSlot';

describe('claimSessionSlot', () => {
  it('R34 the first claim succeeds and a second claim is refused while the first is held', () => {
    const release = claimSessionSlot();
    expect(release).toBeTypeOf('function');
    expect(claimSessionSlot()).toBeUndefined();
    release!();
  });

  it('R34 after the slot is released a new claim succeeds', () => {
    claimSessionSlot()!();
    const again = claimSessionSlot();
    expect(again).toBeTypeOf('function');
    again!();
  });

  it('R34 releasing twice is harmless and a stale release does not free a newer claim', () => {
    const first = claimSessionSlot()!;
    first();
    const second = claimSessionSlot()!;
    first(); // stale: must not free the second session's slot
    expect(claimSessionSlot()).toBeUndefined();
    second();
    claimSessionSlot()!();
  });
});
