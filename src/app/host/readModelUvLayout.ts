import { BufferAttribute, BufferGeometry, type Material } from 'three';
import type { ModelMeshRecord } from '../../viewport/loadModelAsset';

export interface ModelUvLayout {
  geometry: BufferGeometry; // every triangle of every mesh (hidden ones too), with only the UVs and a 32-bit index: the meshes laid one after the other
  materialOfTriangle: Uint32Array; // the model's material index of each triangle, as a slot's materialIndex counts them
  hiddenFlags: Uint8Array | null; // 1 per hidden triangle; null when nothing is hidden
}

type LayoutAsset = { meshes: ReadonlyArray<Pick<ModelMeshRecord, 'full' | 'hidden' | 'sourceMaterial'>>; sourceMaterials: readonly Material[] };

/**
 * Engine R56, mesh edit R30, textures R24: the whole model in UV space as the start and the hidden-texel mask need it: one geometry of the UVs of all meshes
 * (hidden triangles included), the material of each triangle and which triangles are hidden. Pure: reads the shown model's records, changes nothing.
 */
export function readModelUvLayout(asset: LayoutAsset): ModelUvLayout {
  const materialIndexOf = new Map<Material, number>(asset.sourceMaterials.map((material, index) => [material, index]));
  const uvs: number[] = [];
  const indices: number[] = [];
  const materials: number[] = [];
  const hidden: number[] = [];
  let anyHidden = false;
  for (const { sourceMaterial, full, hidden: meshHidden } of asset.meshes) {
    const uv = full.getAttribute('uv');
    if (!uv) continue;
    const base = uvs.length / 2;
    for (let v = 0; v < uv.count; v += 1) uvs.push(uv.getX(v), uv.getY(v));
    const index = full.index;
    const triangles = (index ? index.count : full.getAttribute('position').count) / 3;
    const own = Array.isArray(sourceMaterial) ? sourceMaterial : [sourceMaterial];
    for (let t = 0; t < triangles; t += 1) {
      for (let k = 0; k < 3; k += 1) indices.push(base + (index ? index.getX(t * 3 + k) : t * 3 + k));
      const group = full.groups.find((candidate) => t * 3 >= candidate.start && t * 3 < candidate.start + candidate.count);
      const material = own[group?.materialIndex ?? 0] ?? own[0]!;
      materials.push(materialIndexOf.get(material) ?? 0);
      const flag = meshHidden?.[t] === 1 ? 1 : 0;
      hidden.push(flag);
      if (flag === 1) anyHidden = true;
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('uv', new BufferAttribute(Float32Array.from(uvs), 2));
  geometry.setIndex(new BufferAttribute(Uint32Array.from(indices), 1));
  return { geometry, materialOfTriangle: Uint32Array.from(materials), hiddenFlags: anyHidden ? Uint8Array.from(hidden) : null };
}
