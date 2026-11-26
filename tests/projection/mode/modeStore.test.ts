import { describe, expect, it } from 'vitest';
import { carryOperation, createModeStore, isOperationAvailable, layerOperation } from '../../../src/projection/mode/modeStore';

const closest = (layer: number): boolean[] => [0, 1, 2, 3, 4, 5].map((i) => i === layer);
const entered = (layer = 2) => {
  const store = createModeStore();
  store.getState().enterSet(closest(layer));
  return store;
};

describe('modeStore: defaults and entering a set', () => {
  it('R5 the store starts in Brush mode with Add selected and the brush at 60 / 60 / 0.5', () => {
    const state = createModeStore().getState();
    expect(state.mode).toBe('brush');
    expect(state.operation).toBe('add');
    expect(state.brush).toEqual({ sizePx: 60, strength: 50, softness: 0.5, maxAngleDeg: 90 });
    expect(state.debugOn).toBe(false);
    expect(state.flashRequest).toBeNull();
    expect(state.activeLayers).toEqual([false, false, false, false, false, false]);
  });

  it('R27 entering a set stores the six flags it is given and resets everything else to the defaults', () => {
    const store = createModeStore();
    const state = store.getState();
    state.toggleMode();
    state.selectOperation('equalize');
    state.setBrush({ sizePx: 200, strength: 10, softness: 0.9 });
    state.setDebugOn(true);
    store.getState().enterSet(closest(4));
    const after = store.getState();
    expect(after.activeLayers).toEqual(closest(4));
    expect(after.mode).toBe('brush');
    expect(after.operation).toBe('add');
    expect(after.brush).toEqual({ sizePx: 60, strength: 50, softness: 0.5, maxAngleDeg: 90 });
    expect(after.debugOn).toBe(false);
  });

  it('R27 the flags handed in are copied, so changing the list later does not change the store', () => {
    const flags = closest(1);
    const store = createModeStore();
    store.getState().enterSet(flags);
    flags[1] = false;
    expect(store.getState().activeLayers).toEqual(closest(1));
  });

  it('R27 a list that is not six long is ignored on entry and the store keeps its flags', () => {
    const store = entered(2);
    store.getState().enterSet([true, false]);
    expect(store.getState().activeLayers).toEqual(closest(2));
  });
});

describe('modeStore: Tab and the operation carry-over (R5, R9)', () => {
  it('R5 toggleMode flips Brush to Layer and back', () => {
    const store = entered();
    store.getState().toggleMode();
    expect(store.getState().mode).toBe('layer');
    store.getState().toggleMode();
    expect(store.getState().mode).toBe('brush');
  });

  it('R9 Add and Remove become Add/Remove in Layer mode, and switching back gives Add', () => {
    for (const first of ['add', 'remove'] as const) {
      const store = entered();
      store.getState().selectOperation(first);
      store.getState().toggleMode();
      expect(store.getState().operation, first).toBe('add');
      expect(layerOperation(store.getState())).toBe('add-remove');
      store.getState().toggleMode();
      expect(store.getState().operation, first).toBe('add');
    }
  });

  it('R9 Equalize stays Equalize in both directions', () => {
    const store = entered();
    store.getState().selectOperation('equalize');
    store.getState().toggleMode();
    expect(store.getState().operation).toBe('equalize');
    store.getState().toggleMode();
    expect(store.getState().operation).toBe('equalize');
  });

  it('R9 Restore becomes Equalize in Layer mode, and switching back gives Equalize', () => {
    const store = entered();
    store.getState().selectOperation('restore');
    store.getState().toggleMode();
    expect(store.getState().operation).toBe('equalize');
    expect(layerOperation(store.getState())).toBe('equalize');
    store.getState().toggleMode();
    expect(store.getState().operation).toBe('equalize');
  });

  it('R9 carryOperation is the single rule: Brush to Layer maps remove and restore, Layer to Brush changes nothing', () => {
    expect(carryOperation('add', 'layer')).toBe('add');
    expect(carryOperation('remove', 'layer')).toBe('add');
    expect(carryOperation('equalize', 'layer')).toBe('equalize');
    expect(carryOperation('restore', 'layer')).toBe('equalize');
    for (const op of ['add', 'equalize'] as const) expect(carryOperation(op, 'brush')).toBe(op);
  });
});

describe('modeStore: selecting operations (R9)', () => {
  it('R9 in Brush mode all four operations can be selected', () => {
    const store = entered();
    for (const op of ['add', 'remove', 'equalize', 'restore'] as const) {
      expect(store.getState().selectOperation(op)).toBe(true);
      expect(store.getState().operation).toBe(op);
    }
  });

  it('R9 in Layer mode Add and Equalize can be selected; Remove and Restore are inactive and change nothing', () => {
    const store = entered();
    store.getState().toggleMode();
    expect(store.getState().selectOperation('equalize')).toBe(true);
    expect(store.getState().selectOperation('add')).toBe(true);
    expect(store.getState().selectOperation('remove')).toBe(false);
    expect(store.getState().selectOperation('restore')).toBe(false);
    expect(store.getState().operation).toBe('add');
    store.getState().selectOperation('equalize');
    store.getState().selectOperation('remove');
    expect(store.getState().operation).toBe('equalize');
  });

  it('R9 isOperationAvailable says which segments are active in each mode', () => {
    expect(['add', 'remove', 'equalize', 'restore'].map((op) => isOperationAvailable('brush', op as 'add'))).toEqual([true, true, true, true]);
    expect(['add', 'remove', 'equalize', 'restore'].map((op) => isOperationAvailable('layer', op as 'add'))).toEqual([true, false, true, false]);
  });

  it('R9 layerOperation reads add or remove as add-remove and equalize or restore as equalize', () => {
    expect(layerOperation({ operation: 'add' })).toBe('add-remove');
    expect(layerOperation({ operation: 'remove' })).toBe('add-remove');
    expect(layerOperation({ operation: 'equalize' })).toBe('equalize');
    expect(layerOperation({ operation: 'restore' })).toBe('equalize');
  });
});

describe('modeStore: active layers, brush, debug and flash (R8, R17, R19, R27)', () => {
  it('R19 toggleLayerActive flips one layer and leaves the others', () => {
    const store = entered(2);
    store.getState().toggleLayerActive(0);
    expect(store.getState().activeLayers).toEqual([true, false, true, false, false, false]);
    store.getState().toggleLayerActive(2);
    expect(store.getState().activeLayers).toEqual([true, false, false, false, false, false]);
  });

  it('R19 a layer index outside 0-5 is ignored', () => {
    const store = entered(2);
    for (const bad of [-1, 6, 1.5, Number.NaN]) store.getState().toggleLayerActive(bad);
    expect(store.getState().activeLayers).toEqual(closest(2));
  });

  it('R19 setActiveLayers replaces the six flags; a list of another length is ignored', () => {
    const store = entered(2);
    store.getState().setActiveLayers([true, true, false, false, false, false]);
    expect(store.getState().activeLayers).toEqual([true, true, false, false, false, false]);
    store.getState().setActiveLayers([true]);
    expect(store.getState().activeLayers).toEqual([true, true, false, false, false, false]);
  });

  it('R8 setBrush changes only the fields given', () => {
    const store = entered();
    store.getState().setBrush({ strength: 80 });
    expect(store.getState().brush).toEqual({ sizePx: 60, strength: 80, softness: 0.5, maxAngleDeg: 90 });
  });

  it('R38 the brush max angle is held between 10 and 90 degrees, and a value that is no number is ignored', () => {
    const store = createModeStore();
    const read = (value: number): number => {
      store.getState().setBrush({ maxAngleDeg: value });
      return store.getState().brush.maxAngleDeg;
    };
    expect([read(45), read(3), read(120), read(Number.NaN)]).toEqual([45, 10, 90, 90]);
  });

  it('R8 strength stays within 1-100, softness within 0-1 and size at least 1 px', () => {
    const store = entered();
    store.getState().setBrush({ sizePx: -5, strength: 500, softness: 3 });
    expect(store.getState().brush).toEqual({ sizePx: 1, strength: 100, softness: 1, maxAngleDeg: 90 });
    store.getState().setBrush({ strength: 0, softness: -1 });
    expect(store.getState().brush).toEqual({ sizePx: 1, strength: 1, softness: 0, maxAngleDeg: 90 });
  });

  it('R8 a value that is not a finite number is ignored', () => {
    const store = entered();
    store.getState().setBrush({ sizePx: Number.NaN, strength: Number.POSITIVE_INFINITY, softness: Number.NaN });
    expect(store.getState().brush).toEqual({ sizePx: 60, strength: 50, softness: 0.5, maxAngleDeg: 90 });
  });

  it('R26 setDebugOn holds what it is given', () => {
    const store = entered();
    store.getState().setDebugOn(true);
    expect(store.getState().debugOn).toBe(true);
    store.getState().setDebugOn(false);
    expect(store.getState().debugOn).toBe(false);
  });

  it('R19 a flash request names the layer and each request is a new one, even for the same layer', () => {
    const store = createModeStore();
    expect(store.getState().flashRequest).toBeNull();
    store.getState().requestFlash(3);
    const first = store.getState().flashRequest;
    expect(first?.layer).toBe(3);
    store.getState().requestFlash(3);
    expect(store.getState().flashRequest?.layer).toBe(3);
    expect(store.getState().flashRequest?.id).not.toBe(first?.id);
  });

  it('R19 a flash request for a layer that does not exist is ignored', () => {
    const store = createModeStore();
    store.getState().requestFlash(6);
    store.getState().requestFlash(-1);
    expect(store.getState().flashRequest).toBeNull();
  });

  it('R5 two stores are independent', () => {
    const a = createModeStore();
    const b = createModeStore();
    a.getState().toggleMode();
    expect(b.getState().mode).toBe('brush');
  });
});

describe('modeStore: a mask set (mask-mode R2, R5)', () => {
  const maskStore = (layer = 2) => {
    const store = createModeStore();
    store.getState().enterSet(closest(layer), 'mask');
    return store;
  };

  it('mask-mode R1 entering a set records its kind; a set entered without one is an albedo set', () => {
    expect(maskStore().getState().kind).toBe('mask');
    expect(entered().getState().kind).toBe('albedo');
    const store = maskStore();
    store.getState().enterSet(closest(1));
    expect(store.getState().kind).toBe('albedo');
  });

  it('mask-mode R5 Remove and Equalize cannot be selected in a mask set; Add and Restore can', () => {
    const store = maskStore();
    expect(store.getState().selectOperation('remove')).toBe(false);
    expect(store.getState().selectOperation('equalize')).toBe(false);
    expect(store.getState().operation).toBe('add');
    expect(store.getState().selectOperation('restore')).toBe(true);
    expect(store.getState().operation).toBe('restore');
  });

  it('mask-mode R6 Layer mode of a mask set only has Add/Remove: Restore carries over as Add, not Equalize', () => {
    const store = maskStore();
    store.getState().selectOperation('restore');
    store.getState().toggleMode();
    expect(store.getState().mode).toBe('layer');
    expect(store.getState().operation).toBe('add');
    expect(layerOperation(store.getState())).toBe('add-remove');
  });

  it('mask-mode R2 activating a layer deactivates the others', () => {
    const store = maskStore(2);
    store.getState().toggleLayerActive(4);
    expect(store.getState().activeLayers).toEqual(closest(4));
  });

  it('mask-mode R2 toggling the only active layer keeps it active', () => {
    const store = maskStore(2);
    store.getState().toggleLayerActive(2);
    expect(store.getState().activeLayers).toEqual(closest(2));
  });

  it('mask-mode R1 an albedo set still toggles each layer on its own', () => {
    const store = entered(2);
    store.getState().toggleLayerActive(4);
    expect(store.getState().activeLayers).toEqual([false, false, true, false, true, false]);
    store.getState().toggleLayerActive(2);
    expect(store.getState().activeLayers).toEqual(closest(4));
  });
});
