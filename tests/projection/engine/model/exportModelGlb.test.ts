import { BufferAttribute, BufferGeometry, Vector3, type Mesh, type MeshStandardMaterial } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { checkUvOverlap } from '../../../../src/projection/engine/model/checkUvOverlap';
import { ensureUvs, type UnwrapRunner } from '../../../../src/projection/engine/model/ensureUvs';
import { exportModelGlb } from '../../../../src/projection/engine/model/exportModelGlb';
import { loadModel } from '../../../../src/projection/engine/model/loadModel';
import type { LoadedModel } from '../../../../src/projection/engine/model/modelTypes';
import { unwrapMesh } from '../../../../src/projection/engine/model/unwrapMesh';
import { createNodeXAtlasApi } from '../../../support/createNodeXAtlasApi';
import { installNodeFileReader } from '../../../support/installNodeFileReader';
import { readFixtureModel, type FixtureModelName } from '../../../support/readFixtureModel';

const runInProcess: UnwrapRunner = async (request, hooks) => {
  hooks.onProgress?.({ phase: 'Unwrapping', fraction: 0.5 });
  return unwrapMesh(await createNodeXAtlasApi(), request);
};

beforeAll(installNodeFileReader);

async function loadFixture(name: FixtureModelName): Promise<LoadedModel> {
  const loaded = await loadModel(readFixtureModel(name));
  if (!loaded.ok) throw new Error('load failed');
  return loaded.value;
}

async function unwrappedFixture(name: FixtureModelName): Promise<LoadedModel> {
  const unwrapped = await ensureUvs(await loadFixture(name), { resolution: 2048, paddingTexels: 3 }, {}, runInProcess);
  if (!unwrapped.ok) throw new Error('unwrap failed');
  return unwrapped.value;
}

async function exportAndReload(model: LoadedModel): Promise<{ glb: ArrayBuffer; reloaded: LoadedModel }> {
  const exported = await exportModelGlb(model);
  if (!exported.ok) throw new Error(`export failed: ${exported.error.message}`);
  const reloaded = await loadModel(exported.value);
  if (!reloaded.ok) throw new Error(`reload failed: ${reloaded.error.message}`);
  return { glb: exported.value, reloaded: reloaded.value };
}

function attributeDifference(a: BufferGeometry, b: BufferGeometry, name: string): number {
  const first = a.getAttribute(name).array;
  const second = b.getAttribute(name).array;
  if (first.length !== second.length) return Infinity;
  let largest = 0;
  for (let i = 0; i < first.length; i += 1) largest = Math.max(largest, Math.abs(first[i]! - second[i]!));
  return largest;
}

function sameIndices(a: BufferGeometry, b: BufferGeometry): boolean {
  const first = a.index!.array;
  const second = b.index!.array;
  return first.length === second.length && first.every((value, i) => value === second[i]);
}

describe('exportModelGlb', () => {
  it.each(['T-skarrik-21k', 'dow2-nob-heads-9k'] as const)('R51 a model with generated UVs (%s) comes back with the same counts, positions, normals, indices and UVs', async (name) => {
    const model = await unwrappedFixture(name);
    const { reloaded } = await exportAndReload(model);
    expect(reloaded.meshRecord).toMatchObject({ vertexCount: model.meshRecord.vertexCount, triangleCount: model.meshRecord.triangleCount, uvSource: 'file' });
    expect(attributeDifference(model.geometry, reloaded.geometry, 'position')).toBe(0);
    expect(attributeDifference(model.geometry, reloaded.geometry, 'normal')).toBeLessThan(1e-6); // the exporter re-normalises
    expect(attributeDifference(model.geometry, reloaded.geometry, 'uv')).toBe(0);
    expect(sameIndices(model.geometry, reloaded.geometry)).toBe(true);
  }, 120_000);

  it('R51 a model with UVs from its file (K) comes back with the same UVs and the same overlap report', async () => {
    const model = await loadFixture('kroot_elder_1model');
    const { reloaded } = await exportAndReload(model);
    expect(reloaded.meshRecord.vertexCount).toBe(model.meshRecord.vertexCount);
    expect(attributeDifference(model.geometry, reloaded.geometry, 'uv')).toBe(0);
    expect(checkUvOverlap(reloaded)).toEqual(checkUvOverlap(model));
  }, 120_000);

  it('R51 the UV map of an unwrapped model is unchanged by the export: inside [0,1], no overlap, the same overlap report as before', async () => {
    const model = await unwrappedFixture('T-skarrik-21k');
    const { reloaded } = await exportAndReload(model);
    const uv = reloaded.geometry.getAttribute('uv').array;
    expect(uv.every((value) => value >= -1e-6 && value <= 1 + 1e-6)).toBe(true);
    expect(checkUvOverlap(reloaded)).toEqual(checkUvOverlap(model));
    expect(checkUvOverlap(reloaded).overlappingAreaPct).toBe(0);
  }, 120_000);

  it('R51 a full parse of the GLB with materials on finds one mesh with a uv attribute, one default material and no texture, and no external file', async () => {
    const { glb } = await exportAndReload(await unwrappedFixture('T-skarrik-21k'));
    const scene = (await new GLTFLoader().parseAsync(glb, '')).scene;
    const meshes: Mesh[] = [];
    scene.traverse((object) => {
      if ((object as Mesh).isMesh) meshes.push(object as Mesh);
    });
    expect(meshes).toHaveLength(1);
    expect(meshes[0]!.geometry.getAttribute('uv')).toBeDefined();
    const material = meshes[0]!.material as MeshStandardMaterial;
    expect(material.map).toBeNull();
    expect(material.normalMap).toBeNull();
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, new DataView(glb).getUint32(12, true)))) as { buffers: { uri?: string }[]; images?: unknown[]; textures?: unknown[]; materials: unknown[] };
    expect(json.buffers.every((buffer) => buffer.uri === undefined)).toBe(true);
    expect(json.images ?? []).toHaveLength(0);
    expect(json.textures ?? []).toHaveLength(0);
    expect(json.materials).toHaveLength(1);
  }, 120_000);

  it('R51 the export is a GLB: it starts with the glTF magic and its length field matches', async () => {
    const { glb } = await exportAndReload(await unwrappedFixture('dow2-nob-heads-9k'));
    const view = new DataView(glb);
    expect(view.getUint32(0, true)).toBe(0x46546c67);
    expect(view.getUint32(8, true)).toBe(glb.byteLength);
  }, 120_000);

  it('R51 a model with no UVs is refused as no-uvs', async () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
    geometry.setIndex([0, 1, 2]);
    const model: LoadedModel = { geometry, meshRecord: { id: 'x', name: 'x', vertexCount: 3, triangleCount: 1, uvSource: 'none' }, bounds: { center: new Vector3(), radius: 1 } };
    const exported = await exportModelGlb(model);
    expect(exported.ok).toBe(false);
    if (!exported.ok) expect(exported.error.code).toBe('no-uvs');
  });
});
