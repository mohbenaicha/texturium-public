// @vitest-environment jsdom
import { BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand';
import { createMeshEditStore, type MeshEditState } from '../../../src/meshEdit/meshEditStore';
import { meshEditShortcuts } from '../../../src/meshEdit/shortcutTable';
import { bindViewportInput } from '../../../src/meshEdit/view/bindViewportInput';
import { createEditSession, type EditSession } from '../../../src/meshEdit/view/editCommands';
import type { ModelAsset } from '../../../src/viewport/loadModelAsset';

function quad(x: number): { positions: number[]; uvs: number[]; normals: number[]; indices: number[] } {
  return { positions: [x, 0, 0, x + 1, 0, 0, x + 1, 1, 0, x, 1, 0], uvs: [0, 0, 1, 0, 1, 1, 0, 1], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], indices: [0, 2, 1, 0, 3, 2] };
}

// Mesh 0 holds two islands (elements 1 at x 0..1 and 2 at x 5..6), mesh 1 holds element 3.
function threeElementAsset(): ModelAsset {
  const geometryOf = (quads: ReturnType<typeof quad>[]): BufferGeometry => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(quads.flatMap((q) => q.positions)), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(quads.flatMap((q) => q.normals)), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(quads.flatMap((q) => q.uvs)), 2));
    geometry.setIndex(new BufferAttribute(Uint32Array.from(quads.flatMap((q, i) => q.indices.map((n) => n + i * 4))), 1));
    return geometry;
  };
  const first = new Mesh(geometryOf([quad(0), quad(5)]), new MeshStandardMaterial());
  const second = new Mesh(geometryOf([quad(0)]), new MeshStandardMaterial());
  second.position.set(0, 10, 0);
  const root = new Group();
  root.add(first, second);
  root.updateMatrixWorld(true);
  return {
    root,
    meshes: [first, second].map((mesh, ordinal) => ({ mesh, ordinal, sourceMaterial: mesh.material, full: mesh.geometry, hidden: undefined })),
    textures: [],
    materials: [],
    sourceMaterials: [],
    bounds: { center: new Vector3(), radius: 10 },
    dispose: () => undefined,
  };
}

const WIDTH = 400;
const HEIGHT = 300;

function makeCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  Object.defineProperty(canvas, 'clientWidth', { value: WIDTH });
  Object.defineProperty(canvas, 'clientHeight', { value: HEIGHT });
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: WIDTH, bottom: HEIGHT, width: WIDTH, height: HEIGHT, x: 0, y: 0, toJSON: () => ({}) });
  document.body.appendChild(canvas);
  return canvas;
}

interface Rig {
  canvas: HTMLCanvasElement;
  session: EditSession;
  store: StoreApi<MeshEditState>;
  pickAt: ReturnType<typeof vi.fn>;
  pickInMask: ReturnType<typeof vi.fn>;
  gizmoHot: { value: boolean };
  detach: () => void;
}

function rig(): Rig {
  const canvas = makeCanvas();
  const created = createEditSession(threeElementAsset(), { onChange: () => undefined });
  if (!created.ok) throw new Error('refused');
  const store = createMeshEditStore();
  const camera = new PerspectiveCamera(50, WIDTH / HEIGHT, 0.1, 100);
  camera.position.set(0.5, 0.5, 5);
  camera.updateMatrixWorld(true);
  const pickAt = vi.fn<(x: number, y: number, pass: string, reach?: number) => number>(() => 0);
  const pickInMask = vi.fn((): Set<number> => new Set());
  const gizmoHot = { value: false };
  const detach = bindViewportInput({
    canvas,
    camera: () => camera,
    session: created.value,
    idTarget: { pickAt, pickInMask },
    gizmo: { isHot: () => gizmoHot.value, setOperation: () => undefined },
    store,
    invalidate: () => undefined,
  });
  return { canvas, session: created.value, store, pickAt, pickInMask, gizmoHot, detach };
}

const pointer = (target: EventTarget, type: string, x: number, y: number, init: MouseEventInit = {}): void => {
  target.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, ...init }));
};
const key = (target: EventTarget, name: string, init: KeyboardEventInit = {}): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }));
};
const click = (r: Rig, x: number, y: number, init: MouseEventInit = {}): void => {
  pointer(r.canvas, 'pointerdown', x, y, init);
  pointer(window, 'pointerup', x, y, init);
};
const drag = (r: Rig, from: [number, number], to: [number, number], init: MouseEventInit = {}): void => {
  pointer(r.canvas, 'pointerdown', from[0], from[1], init);
  pointer(window, 'pointermove', to[0], to[1], init);
  pointer(window, 'pointerup', to[0], to[1], init);
};
const sorted = (set: ReadonlySet<number>): number[] => [...set].sort();

let current: Rig;
beforeEach(() => {
  current = rig();
  current.canvas.dispatchEvent(new MouseEvent('pointerenter'));
});
afterEach(() => {
  current.detach();
  current.canvas.remove();
  document.body.innerHTML = '';
});

describe('R6 click selection', () => {
  it('R6 a click selects the element under the cursor and replaces the selection', () => {
    current.session.select('replace', [1]);
    current.pickAt.mockReturnValue(2);
    click(current, 50, 50);
    expect(sorted(current.session.selection())).toEqual([2]);
    expect(current.pickAt).toHaveBeenCalledWith(50, 50, 'visible');
  });

  it('R6 a click on the background clears the selection', () => {
    current.session.select('replace', [1]);
    click(current, 50, 50);
    expect(current.session.selection().size).toBe(0);
  });

  it('R6 Shift + click adds the element, and removes it when it was selected', () => {
    current.session.select('replace', [1]);
    current.pickAt.mockReturnValue(2);
    click(current, 50, 50, { shiftKey: true });
    expect(sorted(current.session.selection())).toEqual([1, 2]);
    click(current, 50, 50, { shiftKey: true });
    expect(sorted(current.session.selection())).toEqual([1]);
  });

  it('R6 a Shift + click on the background changes nothing', () => {
    current.session.select('replace', [1]);
    click(current, 50, 50, { shiftKey: true });
    expect(sorted(current.session.selection())).toEqual([1]);
  });

  it('R6 a press that moves less than 4 px is still a click', () => {
    current.pickAt.mockReturnValue(3);
    drag(current, [50, 50], [52, 51]);
    expect(sorted(current.session.selection())).toEqual([3]);
    expect(current.pickInMask).not.toHaveBeenCalled();
  });

  it('R6 the right and middle buttons are not selection', () => {
    current.pickAt.mockReturnValue(3);
    click(current, 50, 50, { button: 2 });
    click(current, 50, 50, { button: 1 });
    expect(current.session.selection().size).toBe(0);
  });
});

describe('R7 box and lasso selection', () => {
  it('R7 a drag of 4 px or more selects what the box touches and clears the rubber band', () => {
    current.pickInMask.mockReturnValue(new Set([1, 3]));
    drag(current, [10, 20], [110, 120]);
    expect(sorted(current.session.selection())).toEqual([1, 3]);
    const mask = current.pickInMask.mock.calls[0]![0] as { x: number; y: number; width: number; height: number };
    expect(mask).toMatchObject({ x: 10, y: 20, width: 100, height: 100 });
    expect(current.store.getState().shape).toBeNull();
  });

  it('R7 the rubber band is in the store while the button is down', () => {
    pointer(current.canvas, 'pointerdown', 10, 20);
    pointer(window, 'pointermove', 60, 70);
    expect(current.store.getState().shape).toMatchObject({ kind: 'box' });
    pointer(window, 'pointerup', 60, 70);
  });

  it('R7 Shift adds and Alt removes', () => {
    current.session.select('replace', [1]);
    current.pickInMask.mockReturnValue(new Set([2]));
    drag(current, [10, 20], [110, 120], { shiftKey: true });
    expect(sorted(current.session.selection())).toEqual([1, 2]);
    drag(current, [10, 20], [110, 120], { altKey: true });
    expect(sorted(current.session.selection())).toEqual([1]);
  });

  it('R7 the keys B and L choose the tool and the lasso draws a free shape', () => {
    key(document, 'l');
    expect(current.store.getState().tool).toBe('lasso');
    current.pickInMask.mockReturnValue(new Set([2]));
    pointer(current.canvas, 'pointerdown', 10, 10);
    for (const [x, y] of [[100, 10], [100, 100], [10, 100]] as const) pointer(window, 'pointermove', x, y);
    pointer(window, 'pointerup', 10, 100);
    const mask = current.pickInMask.mock.calls[0]![0] as { data: Uint8Array };
    expect(mask.data.some((value) => value === 1)).toBe(true);
    expect(sorted(current.session.selection())).toEqual([2]);
    key(document, 'b');
    expect(current.store.getState().tool).toBe('box');
  });
});

describe('R10 hide and show', () => {
  it('R10 Ctrl + click hides the element under the cursor, trying hidden elements first', () => {
    current.pickAt.mockImplementation((_x, _y, pass) => (pass === 'hidden' ? 0 : 2));
    click(current, 50, 50, { ctrlKey: true });
    expect(current.pickAt.mock.calls.map((call) => call[2])).toEqual(['hidden', 'visible']);
    expect(current.session.isHidden(2)).toBe(true);
  });

  it('R10 Ctrl + click on a hidden element shows it again, even when a visible one is in front', () => {
    current.session.hide([2]);
    current.pickAt.mockImplementation((_x, _y, pass) => (pass === 'hidden' ? 2 : 1));
    click(current, 50, 50, { ctrlKey: true });
    expect(current.session.isHidden(2)).toBe(false);
  });

  it('R10 Ctrl + click on a selected element hides the whole selection', () => {
    current.session.select('replace', [1, 2]);
    current.pickAt.mockImplementation((_x, _y, pass) => (pass === 'hidden' ? 0 : 1));
    click(current, 50, 50, { ctrlKey: true });
    expect(current.session.isHidden(1) && current.session.isHidden(2)).toBe(true);
  });

  it('R10 H hides the selection and Alt + H shows every hidden element', () => {
    current.session.select('replace', [1, 3]);
    key(document, 'h');
    expect(current.session.isHidden(1) && current.session.isHidden(3)).toBe(true);
    key(document, 'h', { altKey: true });
    expect(current.session.isHidden(1) || current.session.isHidden(3)).toBe(false);
  });
});

describe('R31 the shortcut table and the key handler agree', () => {
  const rowOf = (id: string) => meshEditShortcuts.find((entry) => entry.id === id)!;

  it('R31 each single-key row of the table does what its label says when its key is pressed', () => {
    const { session, store } = current;
    store.getState().setTool('lasso');
    key(document, rowOf('mesh-tool-box').keys.toLowerCase());
    expect(store.getState().tool).toBe('box');
    key(document, rowOf('mesh-tool-lasso').keys.toLowerCase());
    expect(store.getState().tool).toBe('lasso');

    session.select('replace', [1]);
    key(document, rowOf('mesh-hide').keys.toLowerCase());
    expect(session.isHidden(1)).toBe(true);
    key(document, 'h', { altKey: true }); // the row says Alt+H
    expect(rowOf('mesh-show-all').keys).toBe('Alt+H');
    expect(session.isHidden(1)).toBe(false);

    session.select('replace', [1]);
    for (const [id, operation] of [['mesh-move', 'move'], ['mesh-scale', 'scale'], ['mesh-rotate', 'rotate']] as const) {
      key(document, rowOf(id).keys.toLowerCase());
      expect(store.getState().transform.phase, id).toBe('dragging');
      expect(store.getState().gizmo).toBe(operation);
      expect(rowOf('mesh-escape').keys).toBe('Esc');
      key(document, 'Escape');
      expect(store.getState().transform.phase).toBe('idle');
    }
    expect(session.selection().size).toBe(1); // the Esc above only cancelled the transform

    key(document, 'z', { ctrlKey: true });
    expect(rowOf('mesh-undo').keys).toMatch(/^Ctrl\+Z/);
    key(document, 'y', { ctrlKey: true });
    expect(rowOf('mesh-redo').keys).toMatch(/Ctrl\+Y$/);
  });

  it('R31 the table has a row for every action the handler binds', () => {
    expect(meshEditShortcuts.map((entry) => entry.id)).toEqual(
      expect.arrayContaining(['mesh-click', 'mesh-ctrl-click', 'mesh-drag', 'mesh-tool-box', 'mesh-tool-lasso', 'mesh-move', 'mesh-scale', 'mesh-rotate', 'mesh-axis', 'mesh-hide', 'mesh-show-all', 'mesh-escape', 'mesh-undo', 'mesh-redo']),
    );
  });
});

describe('R9 R23 clearing and history keys', () => {
  it('R9 Esc with no transform in progress asks to apply and close the mode, and leaves the selection alone', () => {
    current.session.select('replace', [1]);
    key(document, 'Escape');
    expect(current.store.getState().exitRequests).toBe(1);
    expect(current.session.selection().size).toBe(1);
  });

  it('R9 Esc during a G, S or R transform only cancels it and does not ask to apply', () => {
    current.session.select('replace', [1]);
    key(document, 'g');
    key(document, 'x');
    key(document, 'Escape');
    expect(current.store.getState().transform.phase).toBe('idle');
    expect(current.store.getState().exitRequests).toBe(0);
    key(document, 'Escape'); // with nothing running it now applies
    expect(current.store.getState().exitRequests).toBe(1);
  });

  it('R9 Esc, H and Ctrl + Z leave the selection and the history alone while the gizmo is dragging, and Esc does not ask to apply', () => {
    current.session.select('replace', [1]);
    current.session.beginTransform(); // a gizmo drag: the session transforms while the keyboard machine is idle
    key(document, 'Escape');
    key(document, 'h', { altKey: false });
    key(document, 'z', { ctrlKey: true });
    expect(current.session.selection().size).toBe(1);
    expect(current.session.isHidden(1)).toBe(false);
    expect(current.session.isTransforming()).toBe(true);
    expect(current.store.getState().exitRequests).toBe(0);
  });

  it('R4 R25 the keys and the pointer do nothing while Apply or Restore original is running', () => {
    current.session.select('replace', [1]);
    current.store.getState().setLocked(true);
    key(document, 'Escape');
    key(document, 'h');
    key(document, 'g');
    expect(current.session.selection().size).toBe(1);
    expect(current.session.isHidden(1)).toBe(false);
    expect(current.store.getState().transform.phase).toBe('idle');
    expect(current.store.getState().exitRequests).toBe(0);
    click(current, 100, 100);
    expect(current.pickAt).not.toHaveBeenCalled();
  });

  it('R10 Ctrl + click prefers the element exactly under the cursor over one that is only within reach', () => {
    current.pickAt.mockImplementation((_x, _y, pass, reach) => (reach === 0 ? (pass === 'visible' ? 1 : 0) : pass === 'hidden' ? 2 : 0));
    click(current, 100, 100, { ctrlKey: true });
    expect(current.session.isHidden(1)).toBe(true);
    expect(current.session.isHidden(2)).toBe(false);
  });

  it('R23 Ctrl + Z undoes, Ctrl + Shift + Z and Ctrl + Y redo', () => {
    current.session.select('replace', [1]);
    key(document, 'h');
    expect(current.session.canUndo()).toBe(true);
    key(document, 'z', { ctrlKey: true });
    expect(current.session.isHidden(1)).toBe(false);
    key(document, 'z', { ctrlKey: true, shiftKey: true });
    expect(current.session.isHidden(1)).toBe(true);
    key(document, 'z', { ctrlKey: true });
    key(document, 'y', { ctrlKey: true });
    expect(current.session.isHidden(1)).toBe(true);
  });

  it('R23 the keys are ignored while a text field has focus', () => {
    current.session.select('replace', [1]);
    const field = document.createElement('input');
    document.body.appendChild(field);
    key(field, 'h');
    key(field, 'Escape');
    key(field, 'g');
    expect(current.store.getState().exitRequests).toBe(0);
    expect(current.session.isHidden(1)).toBe(false);
    expect(sorted(current.session.selection())).toEqual([1]);
    expect(current.store.getState().transform.phase).toBe('idle');
  });
});

describe('R15 keyboard transform', () => {
  const firstX = (r: Rig): number => (r.session.meshes()[0]!.record.mesh.geometry.getAttribute('position') as BufferAttribute).getX(0);

  const hover = (x: number, y: number): void => pointer(window, 'pointermove', x, y, { buttons: 0 });

  it('R15 G with a selection starts Move at once from the cursor, moving previews with no button held and a left press commits as one undo step', () => {
    current.session.select('replace', [1]);
    hover(200, 150);
    key(document, 'g');
    expect(current.store.getState().transform).toMatchObject({ phase: 'dragging', op: 'move', start: { x: 200, y: 150 } });
    expect(current.store.getState().gizmo).toBe('move');
    hover(300, 150);
    expect(firstX(current)).toBeGreaterThan(0.5);
    expect(current.session.isTransforming()).toBe(true);
    pointer(current.canvas, 'pointerdown', 300, 150);
    expect(current.store.getState().transform.phase).toBe('idle');
    expect(current.session.isTransforming()).toBe(false);
    expect(firstX(current)).toBeGreaterThan(0.5);
    pointer(window, 'pointerup', 300, 150);
    key(document, 'z', { ctrlKey: true });
    expect(firstX(current)).toBeCloseTo(0, 5);
  });

  it('R15 Esc while transforming restores the selection exactly and returns to idle', () => {
    current.session.select('replace', [1]);
    hover(200, 150);
    key(document, 'g');
    hover(300, 150);
    key(document, 'Escape');
    expect(firstX(current)).toBeCloseTo(0, 5);
    expect(current.store.getState().transform.phase).toBe('idle');
    expect(sorted(current.session.selection())).toEqual([1]);
  });

  it('R15 Enter commits the transform', () => {
    current.session.select('replace', [1]);
    hover(200, 150);
    key(document, 'g');
    hover(300, 150);
    key(document, 'Enter');
    expect(current.store.getState().transform.phase).toBe('idle');
    expect(firstX(current)).toBeGreaterThan(0.5);
    expect(current.session.canUndo()).toBe(true);
  });

  it('R15 the press that commits selects nothing, and releasing the button does not commit', () => {
    current.session.select('replace', [1]);
    current.pickAt.mockReturnValue(2);
    hover(200, 150);
    key(document, 'g');
    pointer(window, 'pointerup', 200, 150);
    expect(current.store.getState().transform.phase).toBe('dragging');
    pointer(current.canvas, 'pointerdown', 200, 150);
    pointer(window, 'pointerup', 200, 150);
    expect(sorted(current.session.selection())).toEqual([1]);
    expect(current.pickAt).not.toHaveBeenCalled();
  });

  it('R15 X after G limits the move to the X axis, with the mouse only moving', () => {
    current.session.select('replace', [1]);
    hover(200, 150);
    key(document, 'g');
    key(document, 'x');
    expect(current.store.getState().transform).toMatchObject({ phase: 'dragging', axis: 'x' });
    hover(300, 250);
    const position = current.session.meshes()[0]!.record.mesh.geometry.getAttribute('position') as BufferAttribute;
    expect(position.getY(0)).toBeCloseTo(0, 5);
    expect(position.getX(0)).toBeGreaterThan(0.1);
  });

  it('R15 the Y key limits the move to the scene depth axis (three Z) and the Z key to the vertical axis (three Y)', () => {
    const positionOf = (): BufferAttribute => current.session.meshes()[0]!.record.mesh.geometry.getAttribute('position') as BufferAttribute;
    current.session.select('replace', [1]);
    hover(200, 150);
    key(document, 'g');
    key(document, 'y');
    expect(current.store.getState().transform).toMatchObject({ phase: 'dragging', axis: 'z' });
    hover(300, 100);
    expect(positionOf().getX(0)).toBeCloseTo(0, 5);
    expect(positionOf().getY(0)).toBeCloseTo(0, 5);
    key(document, 'z');
    expect(current.store.getState().transform).toMatchObject({ axis: 'y' });
    key(document, 'z'); // the same key again frees the axis
    expect(current.store.getState().transform).toMatchObject({ axis: null });
  });

  it('R15 G with nothing selected, with no pointer over the viewport, or with a modifier does nothing', () => {
    key(document, 'g');
    expect(current.store.getState().transform.phase).toBe('idle');
    current.session.select('replace', [1]);
    current.canvas.dispatchEvent(new MouseEvent('pointerleave'));
    key(document, 'g');
    expect(current.store.getState().transform.phase).toBe('idle');
    current.canvas.dispatchEvent(new MouseEvent('pointerenter'));
    key(document, 'g', { ctrlKey: true });
    expect(current.store.getState().transform.phase).toBe('idle');
  });

  it('R15 pressing another operation key while transforming switches it and the gizmo mode follows', () => {
    current.session.select('replace', [1]);
    hover(200, 150);
    key(document, 'g');
    hover(300, 150);
    key(document, 'r');
    expect(current.store.getState().transform).toMatchObject({ phase: 'dragging', op: 'rotate', start: { x: 300, y: 150 } });
    expect(current.store.getState().gizmo).toBe('rotate');
    expect(firstX(current)).toBeCloseTo(0, 5); // restarted: the selection is back where it was
  });
});

describe('R14 the gizmo has priority', () => {
  it('R14 a left press while the pointer is on a gizmo handle does not select or start a shape', () => {
    current.session.select('replace', [1]);
    current.pickAt.mockReturnValue(2);
    current.gizmoHot.value = true;
    drag(current, [50, 50], [150, 150]);
    expect(sorted(current.session.selection())).toEqual([1]);
    expect(current.pickInMask).not.toHaveBeenCalled();
    expect(current.pickAt).not.toHaveBeenCalled();
  });
});

describe('R5 leaving', () => {
  it('R5 after detach the keys and the pointer do nothing', () => {
    current.detach();
    current.session.select('replace', [1]);
    key(document, 'h');
    current.pickAt.mockReturnValue(2);
    click(current, 50, 50);
    expect(current.session.isHidden(1)).toBe(false);
    expect(sorted(current.session.selection())).toEqual([1]);
  });
});
