// Engine R10: decorators that add lines to a style: the mesh's triangle edges in the scene, or outlines painted over the finished pixels.
import { LineBasicMaterial, LineSegments, WireframeGeometry, type BufferGeometry } from 'three';
import { measureLongestSide } from '../measureLongestSide';
import { drawOutlines } from '../outlines/drawOutlines';
import type { MeshStyle, TileStyle } from './tileStyle';

const WIREFRAME_COLOR = 0x1a1a1a;

export function withWireframe(base: MeshStyle, geometry: BufferGeometry): MeshStyle {
  const edges = new WireframeGeometry(geometry);
  const material = new LineBasicMaterial({ color: WIREFRAME_COLOR });
  const lines = new LineSegments(edges, material);
  lines.frustumCulled = false;
  base.scene.add(lines);
  base.surface.polygonOffset = true; // the surface is pushed back a little, so the lines on it are not eaten by it
  return {
    ...base,
    dispose: () => {
      base.dispose();
      edges.dispose();
      material.dispose();
    },
  };
}

export function withOutlines(base: TileStyle, geometry: BufferGeometry): TileStyle {
  return {
    ...base,
    paintOver: (renderer, { cameras, placements, pixels, width, height }) =>
      drawOutlines(renderer, { geometry, cameras, placements, pixels, canvasWidth: width, canvasHeight: height, longestSide: measureLongestSide(geometry) }),
  };
}
