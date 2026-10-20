import { Mesh, MeshStandardMaterial, Scene } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import type { Result } from '../errors';
import { requireUvs } from './requireUvs';
import type { LoadedModel } from './modelTypes';

// R51: the loaded model as one self-contained GLB (position, normal, uv, 32-bit index, one default material, no textures).
// The model passed in is not modified.
export async function exportModelGlb(model: LoadedModel): Promise<Result<ArrayBuffer>> {
  const withUvs = requireUvs(model);
  if (!withUvs.ok) return withUvs;
  const scene = new Scene();
  const material = new MeshStandardMaterial({ name: 'default' });
  scene.add(new Mesh(model.geometry, material));
  try {
    const exported = await new GLTFExporter().parseAsync(scene, { binary: true });
    if (!(exported instanceof ArrayBuffer)) return { ok: false, error: { code: 'internal', message: 'Exporting the model failed.', detail: 'the exporter did not return a binary GLB' } };
    return { ok: true, value: exported };
  } catch (error) {
    return { ok: false, error: { code: 'internal', message: 'Exporting the model failed.', detail: error instanceof Error ? error.message : String(error) } };
  } finally {
    material.dispose();
  }
}
