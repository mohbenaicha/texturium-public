import { describe, expect, it } from 'vitest';
import { hiddenElementsOf, setElementsHidden, splitIndexByVisibility } from '../../../src/meshEdit/model/hiddenElements';
import { withTopology, type EditableMesh } from '../../../src/meshEdit/model/editableMesh';

// Two separate triangles (elements 0 and 1) plus a third triangle sharing element 1's vertices.
function twoElements(hidden: number[]): EditableMesh {
  const position = Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 5, 0, 0, 6, 0, 0, 5, 1, 0, 6, 1, 0]);
  return withTopology({
    meshOrdinal: 0,
    attributes: new Map([['position', { array: position, itemSize: 3 }]]),
    index: Uint32Array.from([0, 1, 2, 3, 4, 5, 4, 6, 5]),
    hidden: Uint8Array.from(hidden),
    radius: 6,
  });
}

describe('hidden elements', () => {
  it('R11 splits the index into the visible and the hidden triangles', () => {
    const { visible, hidden } = splitIndexByVisibility(twoElements([0, 1, 0]));
    expect([...visible]).toEqual([0, 1, 2, 4, 6, 5]);
    expect([...hidden]).toEqual([3, 4, 5]);
  });

  it('R10 an element counts as hidden when any of its triangles is', () => {
    expect([...hiddenElementsOf(twoElements([0, 0, 1]))]).toEqual([1]);
    expect([...hiddenElementsOf(twoElements([0, 0, 0]))]).toEqual([]);
  });

  it('R10 hiding an element hides all its triangles and reports exactly the triangles that changed', () => {
    const mesh = twoElements([0, 0, 1]);
    const changed = setElementsHidden(mesh, new Set([1]), true);
    expect([...mesh.hidden]).toEqual([0, 1, 1]);
    expect(changed).toEqual([1]);
  });

  it('R10 showing an element shows all its triangles; showing a visible one changes nothing', () => {
    const mesh = twoElements([1, 1, 1]);
    expect(setElementsHidden(mesh, new Set([0]), false)).toEqual([0]);
    expect([...mesh.hidden]).toEqual([0, 1, 1]);
    expect(setElementsHidden(mesh, new Set([0]), false)).toEqual([]);
  });
});
