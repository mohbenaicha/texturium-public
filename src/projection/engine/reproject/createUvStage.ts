import { Mesh, OrthographicCamera, Scene, type BufferGeometry, type ShaderMaterial, type WebGLRenderer } from 'three';

// What a UV-space pass draws with: the mesh alone in a scene, seen by a fixed camera over the UV square. The vertex shader of
// the material puts each vertex at its uv, so the mesh is never culled. The target, the clearing and the material stay the
// pass's own.
export function createUvStage(geometry: BufferGeometry): { draw(renderer: WebGLRenderer, material: ShaderMaterial): void } {
  const scene = new Scene();
  const mesh = new Mesh(geometry, undefined);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return {
    draw(renderer, material) {
      mesh.material = material;
      renderer.render(scene, camera);
    },
  };
}
