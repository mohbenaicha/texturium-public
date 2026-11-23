import { Color, ShaderMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import { ExistingView } from '../../../../src/projection/engine/session/existingView';

const START = new Uint8ClampedArray(4 * 4 * 4).fill(200);
const LABELS = { labels: new Uint8Array(16).fill(0), palette: [{ label: 0, hex: '#aa2040' }] };

function newView(): { view: ExistingView; mode: () => number } {
  const live = new ShaderMaterial({
    uniforms: { uExistingMode: { value: 0 }, uExisting: { value: null }, uExistingLabels: { value: null }, uExistingPalette: { value: Array.from({ length: 32 }, () => new Color()) } },
  });
  return { view: new ExistingView(live, new AllocationLedger()), mode: () => live.uniforms.uExistingMode!.value as number };
}

describe('ExistingView switch (engine R57)', () => {
  it('engine R57 the switch goes on and off with a start image, and the live blend follows', () => {
    const { view, mode } = newView();
    view.setStart(START, 4);
    expect(view.isAvailable).toBe(true);
    view.setOn(true);
    expect(mode()).toBe(1);
    view.setOn(false);
    expect(view.isOn).toBe(false);
    expect(mode()).toBe(0);
  });

  it('engine R57 the switch goes on and off with labels', () => {
    const { view, mode } = newView();
    view.setLabels(LABELS, 4);
    view.setOn(true);
    expect(mode()).toBe(2);
    view.setOn(false);
    expect(mode()).toBe(0);
  });

  it('engine R57 clearing the start image while the view is on turns it off, so the switch cannot stay on with nothing to show', () => {
    const { view, mode } = newView();
    view.setStart(START, 4);
    view.setOn(true);
    view.setStart(null, 0);
    expect(view.isAvailable).toBe(false);
    expect(view.isOn).toBe(false);
    expect(mode()).toBe(0);
  });

  it('engine R57 clearing the labels while the view is on turns it off', () => {
    const { view } = newView();
    view.setLabels(LABELS, 4);
    view.setOn(true);
    view.setLabels(null, 0);
    expect(view.isOn).toBe(false);
  });

  it('engine R57 switching on with nothing to show stays off', () => {
    const { view, mode } = newView();
    view.setOn(true);
    expect(view.isOn).toBe(false);
    expect(mode()).toBe(0);
  });

  it('engine R57 replacing the start image while the view is on keeps it on', () => {
    const { view, mode } = newView();
    view.setStart(START, 4);
    view.setOn(true);
    view.setStart(START.slice(), 4);
    expect(view.isOn).toBe(true);
    expect(mode()).toBe(1);
  });
});
