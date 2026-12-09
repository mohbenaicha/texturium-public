import { BufferAttribute, BufferGeometry, Texture } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import { createAuxViewInputs } from '../../../../src/projection/engine/reproject/createAuxViewInputs';
import { createCameraRecord, createFakeRenderer } from '../../../support/fakeRenderer';

const reach = vi.hoisted(() => ({ fail: false }));
vi.mock('../../../../src/projection/engine/reproject/buildReachMaps', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../src/projection/engine/reproject/buildReachMaps')>();
  return {
    buildReachMaps: (...args: Parameters<typeof real.buildReachMaps>) => {
      if (reach.fail) throw new Error('no reach map');
      return real.buildReachMaps(...args);
    },
  };
});

const NAMES = { depth: 'some depth', reach: 'some reach' };

function geometry(): BufferGeometry {
  const result = new BufferGeometry();
  result.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  return result;
}

let freed: Texture[];

beforeEach(() => {
  reach.fail = false;
  freed = [];
  vi.spyOn(Texture.prototype, 'dispose').mockImplementation(function (this: Texture) {
    freed.push(this);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createAuxViewInputs', () => {
  const create = (ledger: AllocationLedger, contextLost = false) =>
    createAuxViewInputs(createFakeRenderer({ contextLost }).renderer, geometry(), createCameraRecord('aux-0', 'aux'), 8, ledger, NAMES);

  it('engine R16 R33 returns only the camera, depth, reach and sharpness uniforms, and records the maps under the given names', () => {
    const ledger = new AllocationLedger();
    const result = create(ledger);
    if (!result.ok) throw new Error('not built');
    expect(Object.keys(result.value.uniforms).sort()).toEqual(
      ['uCutCos', 'uDepth', 'uFar', 'uFwd', 'uHalf', 'uMapSize', 'uNear', 'uPlane', 'uPos', 'uReach', 'uRight', 'uSharp', 'uShrink', 'uSlope','uTaper', 'uTol', 'uUp', 'uUseReach'],
    );
    expect(ledger.entries().map((entry) => entry.name)).toEqual(['some depth', 'some reach']);
    result.value.dispose();
    expect(freed).toEqual([result.value.uniforms.uDepth!.value, result.value.uniforms.uReach!.value]);
    expect(ledger.entries().map((entry) => entry.name)).toEqual(['some depth', 'some reach']); // the caller untracks
  });

  it('engine R36 frees the depth texture when the reach map throws', () => {
    reach.fail = true;
    expect(() => create(new AllocationLedger())).toThrow('no reach map');
    expect(freed).toHaveLength(1);
  });

  it('engine R16 passes a depth failure on with nothing to free', () => {
    const result = create(new AllocationLedger(), true);
    expect(!result.ok && result.error.code).toBe('context-lost');
    expect(freed).toEqual([]);
  });
});
