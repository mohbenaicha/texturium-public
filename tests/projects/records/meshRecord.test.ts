import { describe, expect, expectTypeOf, it } from 'vitest';
import type { MeshRecord as EngineMeshRecord } from '../../../src/projection/engine';
import type { MeshRecord } from '../../../src/projects/records/meshRecord';

describe('meshRecord', () => {
  it('shared/materialgen-prep R67 the stored mesh shape and the engine mesh shape are assignable to each other', () => {
    expectTypeOf<MeshRecord>().toEqualTypeOf<EngineMeshRecord>();
    expect(true).toBe(true);
  });
});
