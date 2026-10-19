import { describe, expect, it } from 'vitest';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { applyBrushDrag, SIZE_PER_PX, SOFTNESS_PER_PX, STRENGTH_PER_PX } from '../../../../src/projection/mode/tools/adjustBrush';

describe('applyBrushDrag', () => {
  it('R23 a size drag changes the brush size by the pixels moved: right grows, left shrinks', () => {
    const store = createModeStore();
    expect(applyBrushDrag(store, { kind: 'brush-size', delta: 20, axis: 'x' })).toBe(true);
    expect(store.getState().brush.sizePx).toBe(60 + 20 * SIZE_PER_PX);
    applyBrushDrag(store, { kind: 'brush-size', delta: -50, axis: 'x' });
    expect(store.getState().brush.sizePx).toBe(60 + (20 - 50) * SIZE_PER_PX);
  });

  it('R23 the size stays between the slider\'s 5 and 300 px', () => {
    const store = createModeStore();
    applyBrushDrag(store, { kind: 'brush-size', delta: 10000, axis: 'x' });
    expect(store.getState().brush.sizePx).toBe(300);
    applyBrushDrag(store, { kind: 'brush-size', delta: -10000, axis: 'x' });
    expect(store.getState().brush.sizePx).toBe(5);
  });

  it('R23 a strength drag moves strength up and down and keeps it between 1 and 100', () => {
    const store = createModeStore();
    applyBrushDrag(store, { kind: 'brush-strength', delta: 20, axis: 'y' });
    expect(store.getState().brush.strength).toBeCloseTo(60 + 20 * STRENGTH_PER_PX, 9);
    applyBrushDrag(store, { kind: 'brush-strength', delta: 5000, axis: 'y' });
    expect(store.getState().brush.strength).toBe(100);
    applyBrushDrag(store, { kind: 'brush-strength', delta: -5000, axis: 'y' });
    expect(store.getState().brush.strength).toBe(1);
  });

  it('R23 a softness drag moves softness and keeps it between 0 and 1', () => {
    const store = createModeStore();
    applyBrushDrag(store, { kind: 'brush-softness', delta: 40, axis: 'x' });
    expect(store.getState().brush.softness).toBeCloseTo(0.5 + 40 * SOFTNESS_PER_PX, 9);
    applyBrushDrag(store, { kind: 'brush-softness', delta: 5000, axis: 'x' });
    expect(store.getState().brush.softness).toBe(1);
    applyBrushDrag(store, { kind: 'brush-softness', delta: -5000, axis: 'x' });
    expect(store.getState().brush.softness).toBe(0);
  });

  it('R23 only the setting of the gesture changes', () => {
    const store = createModeStore();
    applyBrushDrag(store, { kind: 'brush-size', delta: 10, axis: 'x' });
    expect(store.getState().brush.strength).toBe(60);
    expect(store.getState().brush.softness).toBe(0.5);
  });

  it('R25 a layer drag is not a brush gesture: nothing changes and false comes back', () => {
    const store = createModeStore();
    const before = JSON.stringify(store.getState().brush);
    expect(applyBrushDrag(store, { kind: 'layer-amount', delta: 30, axis: 'x' })).toBe(false);
    expect(JSON.stringify(store.getState().brush)).toBe(before);
  });
});
