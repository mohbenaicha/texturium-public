// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { CustomPlanRecord } from '../../../../src/generation';
import { useSetupDrafts } from '../../../../src/generation/ui/custom/useSetupDrafts';
import { NANO, planOf, SUNBURST } from './setupHarness';

const camera = { azimuthDeg: 45, elevationDeg: 0, halfInRadii: 1, rightInRadii: 0, upInRadii: 0 };
const PRESET = planOf([[0], [2]], NANO);
const CUSTOM: CustomPlanRecord = { ...planOf([[0]]), userCameras: [camera] };
const EMPTY_CUSTOM = { sheets: [{ cameras: [], settings: SUNBURST }], aux: PRESET.aux };

const drafts = (activePlan: CustomPlanRecord | null, preset = PRESET) => renderHook(() => useSetupDrafts(activePlan, preset, SUNBURST)).result;

describe('useSetupDrafts', () => {
  it('custom-cameras R14 opens on Simple with the active plan, and Custom starts with no camera, one empty image and the preset auxiliary settings', () => {
    const active = planOf([[1]]);
    const result = drafts(active);
    expect(result.current.tab).toBe('simple');
    expect(result.current.plan).toBe(active);
    act(() => result.current.showTab('custom'));
    expect(result.current.plan).toEqual(EMPTY_CUSTOM);
  });

  it('custom-cameras R14 opens on Custom when the active plan has user cameras, and Simple starts as the preset', () => {
    const result = drafts(CUSTOM);
    expect(result.current.tab).toBe('custom');
    expect(result.current.plan).toBe(CUSTOM);
    act(() => result.current.showTab('simple'));
    expect(result.current.plan).toBe(PRESET);
  });

  it('custom-cameras R14 with no active plan opens on Simple with the preset', () => {
    const result = drafts(null);
    expect([result.current.tab, result.current.plan]).toEqual(['simple', PRESET]);
  });

  it('custom-cameras R14 an edit changes the visible draft only, and switching loses nothing', () => {
    const result = drafts(null);
    const edited = planOf([[3]]);
    act(() => result.current.editPlan(() => edited));
    act(() => result.current.showTab('custom'));
    expect(result.current.plan).toEqual(EMPTY_CUSTOM);
    act(() => result.current.showTab('simple'));
    expect(result.current.plan).toBe(edited);
  });

  it('custom-cameras R15 opening a plan switches to its tab and replaces that draft only', () => {
    const result = drafts(null);
    act(() => result.current.openPlan(CUSTOM));
    expect([result.current.tab, result.current.plan]).toEqual(['custom', CUSTOM]);
    act(() => result.current.showTab('simple'));
    expect(result.current.plan).toBe(PRESET);
    const simple = planOf([[5]]);
    act(() => result.current.openPlan(simple));
    expect(result.current.plan).toBe(simple);
    act(() => result.current.showTab('custom'));
    expect(result.current.plan).toBe(CUSTOM);
  });
});
