import { BufferGeometry, Mesh, OrthographicCamera, ShaderMaterial, type Scene, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { createUvStage } from '../../../../src/projection/engine/reproject/createUvStage';

describe('createUvStage', () => {
  it('engine R30 R33 draws the mesh, never culled, with the given material under the fixed UV-square camera', () => {
    const seen: { scene: Scene; camera: OrthographicCamera; material: unknown }[] = [];
    const renderer = {
      render: (scene: Scene, camera: OrthographicCamera) => seen.push({ scene, camera, material: (scene.children[0] as Mesh).material }),
    } as unknown as WebGLRenderer;
    const geometry = new BufferGeometry();
    const [first, second] = [new ShaderMaterial(), new ShaderMaterial()];
    const stage = createUvStage(geometry);

    stage.draw(renderer, first);
    stage.draw(renderer, second);

    expect(seen.map((draw) => draw.material)).toEqual([first, second]);
    expect(seen[0]!.scene).toBe(seen[1]!.scene);
    expect(seen[0]!.camera).toBe(seen[1]!.camera);
    const { scene, camera } = seen[0]!;
    expect(scene.children).toHaveLength(1);
    const mesh = scene.children[0] as Mesh;
    expect(mesh.geometry).toBe(geometry);
    expect(mesh.frustumCulled).toBe(false);
    expect([camera.left, camera.right, camera.top, camera.bottom, camera.near, camera.far]).toEqual([-1, 1, 1, -1, 0, 1]);
    expect(camera.position.toArray()).toEqual([0, 0, 0]);
  });
});
