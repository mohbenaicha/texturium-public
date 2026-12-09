import { BufferGeometry, Float32BufferAttribute, LineSegments, Mesh, MeshLambertMaterial, Scene, ShaderMaterial } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createTileStyle } from '../../../../../src/projection/engine/capture/styles/createTileStyle';

const triangle = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));

function describeStyle(kind: 'grey' | 'wireframe' | 'depth' | 'depth-wireframe' | 'outlines') {
  const style = createTileStyle({ kind }, triangle);
  const surface = style.scene.children.find((child): child is Mesh => child instanceof Mesh)!.material;
  return {
    surface: surface instanceof ShaderMaterial ? 'depth' : surface instanceof MeshLambertMaterial ? 'grey' : 'other',
    edges: style.scene.children.some((child) => child instanceof LineSegments),
    painted: style.paintOver !== undefined,
  };
}

describe('createTileStyle', () => {
  it('engine R10 each style is one surface, with or without edges or painted lines', () => {
    expect(describeStyle('grey')).toEqual({ surface: 'grey', edges: false, painted: false });
    expect(describeStyle('wireframe')).toEqual({ surface: 'grey', edges: true, painted: false });
    expect(describeStyle('depth')).toEqual({ surface: 'depth', edges: false, painted: false });
    expect(describeStyle('depth-wireframe')).toEqual({ surface: 'depth', edges: true, painted: false });
    expect(describeStyle('outlines')).toEqual({ surface: 'grey', edges: false, painted: true });
  });

  it('engine R10 the look style draws the look scene and enters and leaves it', () => {
    const scene = new Scene();
    const leave = vi.fn();
    const look = { scene, enter: vi.fn(() => leave) };
    const style = createTileStyle({ kind: 'look', look }, triangle);
    expect(style.scene).toBe(scene);
    expect(look.enter).not.toHaveBeenCalled();
    style.enter!()();
    expect(leave).toHaveBeenCalledTimes(1);
  });
});
