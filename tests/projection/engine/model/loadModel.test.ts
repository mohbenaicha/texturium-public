import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshBasicMaterial, Vector3, type BufferGeometry, type Mesh } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { loadModel } from '../../../../src/projection/engine/model/loadModel';
import { buildGlb } from '../../../support/buildGlb';
import { readFixtureModel } from '../../../support/readFixtureModel';

const TRIANGLE = [0, 0, 0, 1, 0, 0, 0, 1, 0];

async function parseFirstGeometry(glb: ArrayBuffer): Promise<BufferGeometry> {
  const loader = new GLTFLoader();
  loader.register(() => ({ name: 'test-materials', loadMaterial: () => Promise.resolve(new MeshBasicMaterial()) }));
  const gltf = await loader.parseAsync(glb, '');
  let found: BufferGeometry | undefined;
  gltf.scene.traverse((object) => {
    if (!found && (object as Mesh).isMesh) found = (object as Mesh).geometry;
  });
  if (!found) throw new Error('fixture has no mesh');
  return found;
}

describe('loadModel', () => {
  it('R1 loads a GLB without UVs into indexed geometry and records its counts', async () => {
    const result = await loadModel(readFixtureModel('T-skarrik-21k'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { geometry, meshRecord } = result.value;
    expect(geometry.index).not.toBeNull();
    expect(meshRecord.vertexCount).toBe(9587);
    expect(meshRecord.triangleCount).toBe(18725);
    expect(meshRecord.uvSource).toBe('none');
    expect(geometry.getAttribute('uv')).toBeUndefined();
    expect(geometry.getAttribute('normal')).toBeDefined();
    expect(meshRecord.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('R1 reports bounds that enclose the geometry', async () => {
    const result = await loadModel(readFixtureModel('T-skarrik-21k'));
    if (!result.ok) throw new Error('load failed');
    const { bounds, geometry } = result.value;
    expect(bounds.radius).toBeGreaterThan(0);
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i += 97) {
      const dx = position.getX(i) - bounds.center.x;
      const dy = position.getY(i) - bounds.center.y;
      const dz = position.getZ(i) - bounds.center.z;
      expect(Math.hypot(dx, dy, dz)).toBeLessThanOrEqual(bounds.radius * 1.0001);
    }
  });

  it('R1 rejects bytes that are not a GLB with model-invalid', async () => {
    const result = await loadModel(new TextEncoder().encode('this is not a glb file at all').buffer as ArrayBuffer);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('model-invalid');
  });

  it('R1 rejects a truncated GLB with model-invalid', async () => {
    const truncated = readFixtureModel('T-skarrik-21k').slice(0, 5000);
    const result = await loadModel(truncated);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('model-invalid');
  });

  it('R1 rejects a GLB that has no mesh with model-invalid', async () => {
    const result = await loadModel(buildGlb([]));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('model-invalid');
  });

  it('R2 keeps the UVs of a model that has them byte-identical', async () => {
    const glb = readFixtureModel('kroot_elder_1model');
    const reference = (await parseFirstGeometry(glb)).getAttribute('uv');
    const result = await loadModel(glb);
    if (!result.ok) throw new Error('load failed');
    const loaded = result.value.geometry.getAttribute('uv');
    expect(result.value.meshRecord.uvSource).toBe('file');
    expect(loaded.array).toBeInstanceOf(Float32Array);
    expect(Buffer.from((loaded.array as Float32Array).buffer).equals(Buffer.from((reference.array as Float32Array).buffer))).toBe(true);
  });

  it('R1 gives a non-indexed mesh a trivial index', async () => {
    const result = await loadModel(buildGlb([{ name: 'tri', positions: TRIANGLE }]));
    if (!result.ok) throw new Error('load failed');
    expect(Array.from(result.value.geometry.index!.array)).toEqual([0, 1, 2]);
    expect(result.value.meshRecord.triangleCount).toBe(1);
  });

  it('R1 merges several meshes into one geometry with node transforms applied', async () => {
    const glb = buildGlb([
      { name: 'left', positions: TRIANGLE, indices: [0, 1, 2], uvs: [0, 0, 1, 0, 0, 1] },
      { name: 'right', positions: TRIANGLE, indices: [0, 1, 2], uvs: [0, 0, 1, 0, 0, 1], translation: [10, 0, 0] },
    ]);
    const result = await loadModel(glb);
    if (!result.ok) throw new Error('load failed');
    const { geometry, meshRecord } = result.value;
    expect(meshRecord.vertexCount).toBe(6);
    expect(meshRecord.triangleCount).toBe(2);
    expect(meshRecord.name).toBe('left');
    expect(Array.from(geometry.index!.array)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(geometry.getAttribute('position').getX(3)).toBe(10);
    expect(meshRecord.uvSource).toBe('file');
  });

  it('R1 keeps face normals and vertex normals pointing the same way for a mirrored node', async () => {
    const glb = buildGlb([{ name: 'mirrored', positions: TRIANGLE, indices: [0, 1, 2], scale: [-1, 1, 1] }]);
    const result = await loadModel(glb);
    if (!result.ok) throw new Error('load failed');
    const { geometry } = result.value;
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const [a, b, c] = Array.from(geometry.index!.array);
    const edge1 = new Vector3().fromBufferAttribute(position, b!).sub(new Vector3().fromBufferAttribute(position, a!));
    const edge2 = new Vector3().fromBufferAttribute(position, c!).sub(new Vector3().fromBufferAttribute(position, a!));
    const faceNormal = edge1.cross(edge2);
    expect(faceNormal.dot(new Vector3().fromBufferAttribute(normal, a!))).toBeGreaterThan(0);
  });

  it('R1 refuses a GLB whose buffer is an external file and never fetches it', async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error('network')));
    vi.stubGlobal('fetch', fetchSpy);
    try {
      const glb = buildGlb([{ name: 'tri', positions: TRIANGLE, indices: [0, 1, 2] }], { externalBufferUri: 'http://example.test/model.bin' });
      const result = await loadModel(glb);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('model-invalid');
        expect(result.error.message).toMatch(/external/i);
      }
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('R2 rejects a model where only some meshes have UVs with model-invalid', async () => {
    const glb = buildGlb([
      { name: 'textured', positions: TRIANGLE, indices: [0, 1, 2], uvs: [0, 0, 1, 0, 0, 1] },
      { name: 'bare', positions: TRIANGLE, indices: [0, 1, 2] },
    ]);
    const result = await loadModel(glb);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('model-invalid');
      expect(result.error.message).toMatch(/UV/);
    }
  });
});
