const DOUBLE_CLICK_MS = 300;

interface LayerClickGateDeps {
  onSingle: (layer: number) => void; // the click stood alone: switch the layer on or off
  onDouble: (layer: number) => void; // a second click on the same layer came inside the window: flash it
  windowMs?: number;
}

interface LayerClickGate {
  click(layer: number): void;
  dispose(): void; // drops a held click without acting on it
}

/**
 * Tells a single click from a double click on a layer (mode R19). A click is held for the window; a second click on the same layer inside
 * it turns the pair into one double click, so the layer is never toggled by a double click. A click on another layer lets the held one
 * go through at once.
 */
export function createLayerClickGate({ onSingle, onDouble, windowMs = DOUBLE_CLICK_MS }: LayerClickGateDeps): LayerClickGate {
  let held: { layer: number; timer: ReturnType<typeof setTimeout> } | null = null;

  const release = (): void => {
    if (held === null) return;
    clearTimeout(held.timer);
    const { layer } = held;
    held = null;
    onSingle(layer);
  };

  return {
    click(layer) {
      if (held !== null && held.layer === layer) {
        clearTimeout(held.timer);
        held = null;
        onDouble(layer);
        return;
      }
      release();
      held = { layer, timer: setTimeout(release, windowMs) };
    },
    dispose() {
      if (held !== null) clearTimeout(held.timer);
      held = null;
    },
  };
}
