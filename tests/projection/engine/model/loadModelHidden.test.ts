import { BoxGeometry, Mesh, MeshStandardMaterial, Scene } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { MESH_EDIT_KEY } from '../../../../src/meshEdit/model/hiddenMarks';
import { loadModel } from '../../../../src/projection/engine/model/loadModel';
import { installNodeFileReader } from '../../../support/installNodeFileReader';

beforeAll(installNodeFileReader);

// Mesh 0: a unit box at the origin. Mesh 1: a unit box at x = 100. Marks hide the +X face of mesh 0 (triangles 0 and 1) and all of mesh 1.
async function glbWithMarks(marks: unknown): Promise<ArrayBuffer> {
  const scene = new Scene();
  if (marks !== undefined) scene.userData[MESH_EDIT_KEY] = marks;
  const far = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
  far.position.x = 100;
  scene.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial()), far);
  return (await new GLTFExporter().parseAsync(scene, { binary: true })) as ArrayBuffer;
}

const MARKS = { v: 1, hidden: { '0': [[0, 2]], '1': [[0, 12]] } };

describe('R30 the engine loader and hidden triangles', () => {
  it('R30 skips hidden triangles and the vertices only they used, and says so in the counts', async () => {
    const loaded = await loadModel(await glbWithMarks(MARKS));
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(loaded.value.meshRecord.triangleCount).toBe(10);
    expect(loaded.value.meshRecord.vertexCount).toBe(20);
    expect(loaded.value.geometry.index!.count).toBe(30);
  });

  it('R13 R30 the bounds come from the visible part only', async () => {
    const loaded = await loadModel(await glbWithMarks(MARKS));
    if (!loaded.ok) throw new Error('load failed');
    expect(loaded.value.bounds.radius).toBeLessThan(2);
    expect(Math.abs(loaded.value.bounds.center.x)).toBeLessThan(1);
  });

  it('R30 includeHidden returns the whole model', async () => {
    const loaded = await loadModel(await glbWithMarks(MARKS), { includeHidden: true });
    if (!loaded.ok) throw new Error('load failed');
    expect(loaded.value.meshRecord.triangleCount).toBe(24);
    expect(loaded.value.meshRecord.vertexCount).toBe(48);
    expect(loaded.value.bounds.radius).toBeGreaterThan(40);
  });

  it('R30 a file without marks loads exactly as before', async () => {
    const loaded = await loadModel(await glbWithMarks(undefined));
    if (!loaded.ok) throw new Error('load failed');
    expect(loaded.value.meshRecord.triangleCount).toBe(24);
  });

  it('R30 a model with every triangle hidden is refused with a reason', async () => {
    const loaded = await loadModel(await glbWithMarks({ v: 1, hidden: { '0': [[0, 12]], '1': [[0, 12]] } }));
    expect(loaded.ok).toBe(false);
    if (!loaded.ok) expect(loaded.error.message).toMatch(/hidden/i);
  });
});
