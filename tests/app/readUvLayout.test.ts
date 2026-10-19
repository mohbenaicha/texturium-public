import { describe, expect, it, vi } from 'vitest';
import { readUvLayout } from '../../src/app/uv/readUvLayout';
import { CLEAN_OVERLAP, quadModel } from './uvLayoutFixtures';

describe('readUvLayout', () => {
  it('R7 a model with UVs gives its UV numbers and triangle indices', () => {
    const layout = readUvLayout(quadModel(), () => CLEAN_OVERLAP);
    expect(layout.hasUvs).toBe(true);
    expect(Array.from(layout.uvs)).toEqual([0, 0, 1, 0, 1, 1, 0, 1]);
    expect(Array.from(layout.indices)).toEqual([0, 1, 2, 0, 2, 3]);
  });

  it('R7 the overlap report is the one the check returned for that model', () => {
    const report = { overlappingAreaPct: 12, mirroredIslands: 1, warnings: ['12% of the UV space is used twice.'] };
    const check = vi.fn(() => report);
    const model = quadModel();
    expect(readUvLayout(model, check).overlap).toEqual(report);
    expect(check).toHaveBeenCalledWith(model);
  });

  it('R7 a model without UVs has none, an empty layout, and no overlap check is run', () => {
    const check = vi.fn(() => CLEAN_OVERLAP);
    const layout = readUvLayout(quadModel(false), check);
    expect(layout.hasUvs).toBe(false);
    expect(layout.uvs.length).toBe(0);
    expect(layout.overlap).toBeNull();
    expect(check).not.toHaveBeenCalled();
  });
});
