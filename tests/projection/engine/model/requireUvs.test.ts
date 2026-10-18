import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { LoadedModel } from '../../../../src/projection/engine/model/modelTypes';
import { requireUvs } from '../../../../src/projection/engine/model/requireUvs';

function modelWith(uvSource: LoadedModel['meshRecord']['uvSource']): LoadedModel {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  if (uvSource !== 'none') geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1]), 2));
  geometry.setIndex([0, 1, 2]);
  return {
    geometry,
    meshRecord: { id: 'm', name: 'm', vertexCount: 3, triangleCount: 1, uvSource },
    bounds: { center: new Vector3(), radius: 1 },
  };
}

describe('requireUvs', () => {
  it('R45 refuses a model without UVs with no-uvs', () => {
    const result = requireUvs(modelWith('none'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('no-uvs');
  });

  it('R45 passes a model with file UVs and a model with generated UVs', () => {
    expect(requireUvs(modelWith('file')).ok).toBe(true);
    expect(requireUvs(modelWith('generated')).ok).toBe(true);
  });

  it('R45 trusts the geometry over the record: a record claiming UVs without a uv attribute is refused', () => {
    const model = modelWith('none');
    model.meshRecord.uvSource = 'file';
    const result = requireUvs(model);
    expect(result.ok).toBe(false);
  });
});
