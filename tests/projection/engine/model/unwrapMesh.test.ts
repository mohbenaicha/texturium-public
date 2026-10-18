import { beforeAll, describe, expect, it } from 'vitest';
import { loadModel } from '../../../../src/projection/engine/model/loadModel';
import { DEFAULT_UNWRAP_OPTIONS } from '../../../../src/projection/engine/model/modelTypes';
import {
  unwrapMesh,
  XATLAS_LIBRARY_VERSION,
  type UnwrapRequest,
  type UnwrapOutput,
} from '../../../../src/projection/engine/model/unwrapMesh';
import { createNodeXAtlasApi } from '../../../support/createNodeXAtlasApi';
import { readFixtureModel } from '../../../support/readFixtureModel';
import packageJson from 'xatlasjs/package.json';

async function requestFor(name: 'T-skarrik-21k' | 'dow2-nob-heads-9k', options = DEFAULT_UNWRAP_OPTIONS): Promise<UnwrapRequest> {
  const loaded = await loadModel(readFixtureModel(name));
  if (!loaded.ok) throw new Error('load failed');
  const { geometry } = loaded.value;
  return {
    positions: geometry.getAttribute('position').array as Float32Array,
    indices: geometry.index!.array as Uint32Array,
    options,
  };
}

describe('unwrapMesh', () => {
  let tOutput: UnwrapOutput;
  let tRequest: UnwrapRequest;

  beforeAll(async () => {
    tRequest = await requestFor('T-skarrik-21k');
    tOutput = await unwrapMesh(await createNodeXAtlasApi(), tRequest);
  }, 60_000);

  it('R3 splits seam vertices: the T model grows from 9587 to about 16135 vertices', () => {
    expect(tOutput.positions.length / 3).toBeGreaterThan(15_900);
    expect(tOutput.positions.length / 3).toBeLessThan(16_400);
  });

  it('R3 keeps every triangle and points the index at valid vertices', () => {
    expect(tOutput.indices.length).toBe(tRequest.indices.length);
    const vertexCount = tOutput.positions.length / 3;
    expect(Math.max(...tOutput.indices)).toBeLessThan(vertexCount);
  });

  it('R3 gives every vertex a UV inside [0,1]', () => {
    expect(tOutput.uvs.length / 2).toBe(tOutput.positions.length / 3);
    for (const value of tOutput.uvs) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it('R3 maps each new vertex back to the original vertex it was split from', () => {
    expect(tOutput.oldIndexes.length).toBe(tOutput.positions.length / 3);
    for (let i = 0; i < tOutput.oldIndexes.length; i += 53) {
      const old = tOutput.oldIndexes[i]!;
      expect(tOutput.positions[3 * i]).toBe(tRequest.positions[3 * old]);
      expect(tOutput.positions[3 * i + 1]).toBe(tRequest.positions[3 * old + 1]);
      expect(tOutput.positions[3 * i + 2]).toBe(tRequest.positions[3 * old + 2]);
    }
  });

  it('R46 reports the time the unwrap took', () => {
    expect(tOutput.ms).toBeGreaterThan(0);
  });

  it('R46 pins the library version to the installed xatlasjs', () => {
    expect(XATLAS_LIBRARY_VERSION).toBe(packageJson.version);
  });

  it('R46 honours the chosen resolution: all UVs stay inside [0,1] at 1K as well', async () => {
    const request = await requestFor('dow2-nob-heads-9k', { resolution: 1024, paddingTexels: 5 });
    const output = await unwrapMesh(await createNodeXAtlasApi(), request);
    expect(output.positions.length / 3).toBeGreaterThan(request.positions.length / 3);
    for (const value of output.uvs) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  }, 60_000);

  it('R3 refuses a mesh the unwrapper cannot index (more than 65535 vertices) with UnwrapLimitError', async () => {
    const request: UnwrapRequest = {
      positions: new Float32Array(3 * 70_000),
      indices: new Uint32Array([0, 1, 2]),
      options: DEFAULT_UNWRAP_OPTIONS,
    };
    await expect(unwrapMesh(await createNodeXAtlasApi(), request)).rejects.toMatchObject({ name: 'UnwrapLimitError' });
  });

  it('R3 refuses a result whose seam splits push the vertex count past 65535 with UnwrapLimitError', async () => {
    const calls: string[] = [];
    const api = {
      createAtlas: async () => void calls.push('create'),
      addMesh: async () => void calls.push('add'),
      generateAtlas: async () => ({
        meshes: [{ vertexCount: 70_000, vertex: { vertices: new Float32Array(0), coords1: new Float32Array(0) }, index: [], oldIndexes: [] }],
      }),
      destroyAtlas: async () => void calls.push('destroy'),
    } as unknown as Parameters<typeof unwrapMesh>[0];
    const request: UnwrapRequest = {
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      indices: new Uint32Array([0, 1, 2]),
      options: DEFAULT_UNWRAP_OPTIONS,
    };
    await expect(unwrapMesh(api, request)).rejects.toMatchObject({ name: 'UnwrapLimitError' });
    expect(calls).toContain('destroy'); // the atlas is released even when the result is refused
  });
});
