import { describe, expect, it, vi } from 'vitest';
import { ensureUvs, type UnwrapRunner } from '../../../../src/projection/engine/model/ensureUvs';
import { loadModel } from '../../../../src/projection/engine/model/loadModel';
import type { LoadedModel } from '../../../../src/projection/engine/model/modelTypes';
import { unwrapMesh } from '../../../../src/projection/engine/model/unwrapMesh';
import { createNodeXAtlasApi } from '../../../support/createNodeXAtlasApi';
import { readFixtureModel } from '../../../support/readFixtureModel';

// Runs the real xatlas code in this process instead of a Web Worker.
const runInProcess: UnwrapRunner = async (request, hooks) => {
  hooks.onProgress?.({ phase: 'Unwrapping', fraction: 0.5 });
  return unwrapMesh(await createNodeXAtlasApi(), request);
};

async function loadFixture(name: 'T-skarrik-21k' | 'kroot_elder_1model'): Promise<LoadedModel> {
  const loaded = await loadModel(readFixtureModel(name));
  if (!loaded.ok) throw new Error('load failed');
  return loaded.value;
}

describe('ensureUvs', () => {
  it('R3 gives the T model UVs and splits its seam vertices', async () => {
    const model = await loadFixture('T-skarrik-21k');
    const result = await ensureUvs(model, { resolution: 2048, paddingTexels: 3 }, {}, runInProcess);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { geometry, meshRecord } = result.value;
    expect(geometry.getAttribute('uv').count).toBe(geometry.getAttribute('position').count);
    expect(meshRecord.uvSource).toBe('generated');
    expect(meshRecord.vertexCount).toBeGreaterThan(15_900);
    expect(meshRecord.triangleCount).toBe(18725);
  }, 60_000);

  it('R46 returns a report with the options used, vertex counts before and after, time and library', async () => {
    const model = await loadFixture('T-skarrik-21k');
    const result = await ensureUvs(model, { resolution: 1024, paddingTexels: 5 }, {}, runInProcess);
    if (!result.ok) throw new Error('unwrap failed');
    const report = result.value.meshRecord.unwrap;
    expect(report?.options).toEqual({ resolution: 1024, paddingTexels: 5 });
    expect(report?.vertsBefore).toBe(9587);
    expect(report?.vertsAfter).toBe(result.value.meshRecord.vertexCount);
    expect(report?.ms).toBeGreaterThan(0);
    expect(report?.library).toBe('xatlasjs');
    expect(report?.libraryVersion).toBe('0.2.0');
  }, 60_000);

  it('R46 leaves the model it was given untouched', async () => {
    const model = await loadFixture('T-skarrik-21k');
    await ensureUvs(model, { resolution: 1024, paddingTexels: 3 }, {}, runInProcess);
    expect(model.geometry.getAttribute('position').count).toBe(9587);
    expect(model.geometry.getAttribute('uv')).toBeUndefined();
    expect(model.meshRecord.uvSource).toBe('none');
  }, 60_000);

  it('R3 carries normals along: a split vertex keeps the normal of the vertex it came from', async () => {
    const model = await loadFixture('T-skarrik-21k');
    const result = await ensureUvs(model, { resolution: 1024, paddingTexels: 3 }, {}, runInProcess);
    if (!result.ok) throw new Error('unwrap failed');
    const originalPosition = model.geometry.getAttribute('position');
    const originalNormal = model.geometry.getAttribute('normal');
    const byPosition = new Map<string, [number, number, number]>();
    for (let i = 0; i < originalPosition.count; i += 1) {
      byPosition.set(`${originalPosition.getX(i)},${originalPosition.getY(i)},${originalPosition.getZ(i)}`, [
        originalNormal.getX(i),
        originalNormal.getY(i),
        originalNormal.getZ(i),
      ]);
    }
    const newPosition = result.value.geometry.getAttribute('position');
    const newNormal = result.value.geometry.getAttribute('normal');
    for (let i = 0; i < newPosition.count; i += 41) {
      const expected = byPosition.get(`${newPosition.getX(i)},${newPosition.getY(i)},${newPosition.getZ(i)}`);
      expect(expected).toBeDefined();
      expect(newNormal.getX(i)).toBeCloseTo(expected![0], 5);
      expect(newNormal.getY(i)).toBeCloseTo(expected![1], 5);
      expect(newNormal.getZ(i)).toBeCloseTo(expected![2], 5);
    }
  }, 60_000);

  it('R47 re-unwraps a model that already has UVs and marks them generated', async () => {
    const model = await loadFixture('kroot_elder_1model');
    expect(model.meshRecord.uvSource).toBe('file');
    const result = await ensureUvs(model, { resolution: 2048, paddingTexels: 3 }, {}, runInProcess);
    if (!result.ok) throw new Error('unwrap failed');
    expect(result.value.meshRecord.uvSource).toBe('generated');
    expect(result.value.meshRecord.unwrap?.vertsBefore).toBe(18392);
  }, 60_000);

  it('R15 forwards progress from the runner to the caller', async () => {
    const model = await loadFixture('T-skarrik-21k');
    const onProgress = vi.fn();
    await ensureUvs(model, { resolution: 1024, paddingTexels: 3 }, { onProgress }, runInProcess);
    expect(onProgress).toHaveBeenCalledWith({ phase: 'Unwrapping', fraction: 0.5 });
  }, 60_000);

  it('R3 returns aborted without running when the signal is already aborted', async () => {
    const model = await loadFixture('T-skarrik-21k');
    const runner = vi.fn(runInProcess);
    const controller = new AbortController();
    controller.abort();
    const result = await ensureUvs(model, { resolution: 1024, paddingTexels: 3 }, { signal: controller.signal }, runner);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('aborted');
    expect(runner).not.toHaveBeenCalled();
  });

  it('R3 returns aborted when the signal fires while the unwrap runs', async () => {
    const model = await loadFixture('T-skarrik-21k');
    const controller = new AbortController();
    const runner: UnwrapRunner = async (_request, hooks) => {
      controller.abort();
      hooks.signal?.throwIfAborted();
      throw new Error('should not get here');
    };
    const result = await ensureUvs(model, { resolution: 1024, paddingTexels: 3 }, { signal: controller.signal }, runner);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('aborted');
  });

  it('R3 maps the unwrapper vertex limit to model-invalid with a readable message', async () => {
    const model = await loadFixture('T-skarrik-21k');
    const runner: UnwrapRunner = async () => {
      const error = new Error('too many vertices');
      error.name = 'UnwrapLimitError';
      throw error;
    };
    const result = await ensureUvs(model, { resolution: 1024, paddingTexels: 3 }, {}, runner);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('model-invalid');
      expect(result.error.message).toMatch(/too many vertices/i);
    }
  });

  it('R3 maps any other runner failure to internal', async () => {
    const model = await loadFixture('T-skarrik-21k');
    const runner: UnwrapRunner = async () => {
      throw new Error('wasm exploded');
    };
    const result = await ensureUvs(model, { resolution: 1024, paddingTexels: 3 }, {}, runner);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('internal');
      expect(result.error.detail).toBe('wasm exploded');
    }
  });
});
