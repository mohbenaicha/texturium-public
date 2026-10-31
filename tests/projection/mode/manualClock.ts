// A frame clock the test turns by hand: work asked for with requestAnimationFrame waits for frame(), as in the app.
export interface ManualClock {
  requestAnimationFrame(callback: FrameRequestCallback): number;
  cancelAnimationFrame(id: number): void;
  frame(time?: number): void; // runs every callback that was waiting, once, with the frame timestamp in milliseconds (0 when not given)
  isWaiting(): boolean;
}

export function createManualClock(): ManualClock {
  let counter = 0;
  const waiting = new Map<number, FrameRequestCallback>();
  return {
    requestAnimationFrame(callback) {
      counter += 1;
      waiting.set(counter, callback);
      return counter;
    },
    cancelAnimationFrame: (id) => void waiting.delete(id),
    frame(time = 0) {
      const callbacks = [...waiting.values()];
      waiting.clear();
      callbacks.forEach((callback) => callback(time));
    },
    isWaiting: () => waiting.size > 0,
  };
}
