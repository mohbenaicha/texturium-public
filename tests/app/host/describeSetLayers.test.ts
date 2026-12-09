import { describe, expect, it } from 'vitest';
import { describeSetLayers } from '../../../src/app/host/describeSetLayers';
import type { SavedSetRecord } from '../../../src/projects/records/savedSetRecord';

const camera = (id: string, role: 'core' | 'aux', layerIndex: number | undefined, position: [number, number, number], target: [number, number, number]) =>
  ({ id, role, ...(layerIndex === undefined ? {} : { layerIndex }), position, target }) as unknown;
const setWith = (cameras: unknown[]) => ({ cameras }) as unknown as SavedSetRecord;

describe('describeSetLayers (mode R4, R27)', () => {
  it('R4 one entry per core layer, in layer order whatever the order of the records, each looking from its position to its target', () => {
    const { layers } = describeSetLayers(
      setWith([
        camera('c1', 'core', 1, [0, 0, 5], [0, 0, 1]),
        camera('c0', 'core', 0, [0, 0, 5], [0, 0, 0]),
        camera('a0', 'aux', undefined, [1, 1, 1], [0, 0, 0]),
      ]),
      [],
    );
    expect(layers.map((layer) => layer.viewDirection)).toEqual([
      { x: 0, y: 0, z: -5 },
      { x: 0, y: 0, z: -4 },
    ]);
  });

  it('R4 each layer carries its picture url by layer number, and null while it has none', () => {
    const { layers } = describeSetLayers(setWith([camera('c0', 'core', 0, [1, 0, 0], [0, 0, 0]), camera('c1', 'core', 1, [0, 1, 0], [0, 0, 0])]), ['blob:front']);
    expect(layers.map((layer) => layer.pictureUrl)).toEqual(['blob:front', null]);
  });

  it('R4 the auxiliary views are not part of the result at all', () => {
    const described = describeSetLayers(setWith([camera('c0', 'core', 0, [1, 0, 0], [0, 0, 0]), camera('a0', 'aux', undefined, [0, 1, 0], [0, 0, 0])]), []);
    expect(Object.keys(described)).toEqual(['layers']);
    expect(described.layers).toHaveLength(1);
  });

  it('custom-cameras R24 each layer carries the name of its camera in the set', () => {
    const named = { ...(camera('c0', 'core', 0, [1, 0, 0], [0, 0, 0]) as object), name: 'Camera 1' };
    expect(describeSetLayers(setWith([named]), []).layers[0]!.name).toBe('Camera 1');
  });
});
