import { describe, expect, it } from 'vitest';
import { readProjectRecord } from '../../../src/projects/records/readProjectRecord';
import { describeTextureSizeRisk, listTextureSizes, readTextureSizeOf, TEXTURE_SIZES } from '../../../src/textureSize/textureSize';
import { sampleProjectRecord } from '../projectFixtures';
import { createTestStore, sampleNewProject } from '../store/storeFixtures';

const MESH = { id: 'mesh-2', name: 'plate', vertexCount: 10, triangleCount: 4, uvSource: 'generated' as const };

async function storedSize(test: Awaited<ReturnType<typeof createTestStore>>): Promise<number | undefined> {
  const loaded = await test.store.loadProject('id-1');
  if (!loaded.ok) throw new Error('load failed');
  return loaded.value.textureSizePx;
}

describe('texture size of a project (projects R18)', () => {
  it('projects R18 the five sizes, 2048 when none is saved', () => {
    expect(TEXTURE_SIZES).toEqual([512, 1024, 2048, 4096, 8192]);
    expect(readTextureSizeOf(sampleProjectRecord())).toBe(2048);
    expect(readTextureSizeOf(sampleProjectRecord({ textureSizePx: 512 }))).toBe(512);
  });

  it('projects R18 sizes above the device maximum are not offered', () => {
    expect(listTextureSizes(16384)).toEqual([512, 1024, 2048, 4096, 8192]);
    expect(listTextureSizes(4096)).toEqual([512, 1024, 2048, 4096]);
  });

  it('projects R18 4K warns, 8K says it is a risk, smaller sizes say nothing', () => {
    expect(describeTextureSizeRisk(2048)).toBeNull();
    expect(describeTextureSizeRisk(4096)).toContain('more memory');
    expect(describeTextureSizeRisk(8192)).toMatch(/^Risk:.*crash/);
  });

  it('projects R18 a stored record keeps its size and refuses one that is not offered', () => {
    expect(readProjectRecord({ ...sampleProjectRecord(), textureSizePx: 8192 }).textureSizePx).toBe(8192);
    expect(() => readProjectRecord({ ...sampleProjectRecord(), textureSizePx: 3000 })).toThrow();
  });

  it('projects R18 a new project stores the chosen size', async () => {
    const test = await createTestStore();
    await test.store.createProject({ ...sampleNewProject(), textureSizePx: 4096 });
    expect(await storedSize(test)).toBe(4096);
  });

  it('projects R18 replacing the model writes a new size, and without one keeps the old', async () => {
    const test = await createTestStore();
    await test.store.createProject({ ...sampleNewProject(), textureSizePx: 4096 });
    await test.blobs.put('id-1', 'model-new.glb', new Blob(['x']));
    await test.store.replaceProjectModel('id-1', { modelBlobKey: 'model-new.glb', mesh: MESH });
    expect(await storedSize(test)).toBe(4096);
    await test.blobs.put('id-1', 'model-next.glb', new Blob(['y']));
    await test.store.replaceProjectModel('id-1', { modelBlobKey: 'model-next.glb', mesh: MESH, textureSizePx: 1024 });
    expect(await storedSize(test)).toBe(1024);
  });

  it('projects R18 saving a stale record does not change the stored size', async () => {
    const test = await createTestStore();
    const created = await test.store.createProject({ ...sampleNewProject(), textureSizePx: 4096 });
    if (!created.ok) throw new Error('create failed');
    await test.store.saveProject({ ...created.value, textureSizePx: 512 });
    expect(await storedSize(test)).toBe(4096);
  });
});
