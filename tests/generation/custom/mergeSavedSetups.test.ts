import { describe, expect, it } from 'vitest';
import { mergeSavedSetups } from '../../../src/generation/custom/mergeSavedSetups';
import type { CustomPlanRecord, NamedPlanRecord, SheetSettings } from '../../../src/generation/custom/planTypes';

const settings: SheetSettings = { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' };
const plan = (...cameras: number[]): CustomPlanRecord => ({ sheets: [{ cameras, settings }], aux: null });
const setup = (name: string, body: CustomPlanRecord): NamedPlanRecord => ({ name, plan: body });
const names = (list: NamedPlanRecord[]) => list.map((entry) => entry.name);

describe('mergeSavedSetups (custom-cameras R6)', () => {
  it('custom-cameras R6 a setup with a new name is appended', () => {
    const merged = mergeSavedSetups([setup('a', plan(0))], [setup('b', plan(1))]);
    expect(merged).toEqual([setup('a', plan(0)), setup('b', plan(1))]);
  });

  it('custom-cameras R6 a setup of the same name and an equal plan is skipped, whatever the key order', () => {
    const reordered: CustomPlanRecord = { aux: null, sheets: [{ settings: { quality: 'low', resolutionKey: '1K', modelId: settings.modelId, provider: 'openai' }, cameras: [0] }] };
    expect(mergeSavedSetups([setup('a', plan(0))], [setup('a', reordered)])).toEqual([setup('a', plan(0))]);
  });

  it('custom-cameras R6 a taken name with another plan gets (2), then (3)', () => {
    const once = mergeSavedSetups([setup('a', plan(0))], [setup('a', plan(1))]);
    expect(names(once)).toEqual(['a', 'a (2)']);
    expect(names(mergeSavedSetups(once, [setup('a', plan(2))]))).toEqual(['a', 'a (2)', 'a (3)']);
  });

  it('custom-cameras R6 an equal plan already under a numbered name is skipped, so a second run adds nothing', () => {
    const incoming = [setup('a', plan(1)), setup('b', plan(2))];
    const once = mergeSavedSetups([setup('a', plan(0))], incoming);
    expect(mergeSavedSetups(once, incoming)).toEqual(once);
  });

  it('custom-cameras R6 an equal plan under an unrelated name does not stop the append', () => {
    expect(names(mergeSavedSetups([setup('a', plan(0))], [setup('b', plan(0))]))).toEqual(['a', 'b']);
    expect(names(mergeSavedSetups([setup('a (x)', plan(0))], [setup('a', plan(0))]))).toEqual(['a (x)', 'a']);
  });

  it('custom-cameras R6 a difference in the aux sheet, the settings or a user camera is a different plan', () => {
    const camera = { azimuthDeg: 0, elevationDeg: 0, halfInRadii: 1, rightInRadii: 0, upInRadii: 0 };
    const variants: CustomPlanRecord[] = [
      { ...plan(0), aux: { settings } },
      { sheets: [{ cameras: [0], settings: { ...settings, quality: null } }], aux: null },
      { ...plan(0), userCameras: [camera] },
    ];
    for (const variant of variants) expect(names(mergeSavedSetups([setup('a', plan(0))], [setup('a', variant)]))).toEqual(['a', 'a (2)']);
    const framed = setup('a', { ...plan(0), userCameras: [camera] });
    const moved = setup('a', { ...plan(0), userCameras: [{ ...camera, upInRadii: 0.1 }] });
    expect(names(mergeSavedSetups([framed], [moved]))).toEqual(['a', 'a (2)']);
    expect(mergeSavedSetups([framed], [framed])).toEqual([framed]);
  });

  it('custom-cameras R6 neither input list is changed', () => {
    const app = [setup('a', plan(0))];
    const incoming = [setup('a', plan(1))];
    mergeSavedSetups(app, incoming);
    expect(app).toEqual([setup('a', plan(0))]);
    expect(incoming).toEqual([setup('a', plan(1))]);
  });
});
