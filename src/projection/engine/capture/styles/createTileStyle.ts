// Engine R10: the one place that turns a style's name into what is drawn.
import type { BufferGeometry } from 'three';
import type { SnapshotStyle } from '../captureTypes';
import { withOutlines, withWireframe } from './lineStyles';
import { createAlbedoStyle, createDepthStyle, createGreyStyle } from './meshStyles';
import type { TileStyle } from './tileStyle';

export function createTileStyle(style: SnapshotStyle, geometry: BufferGeometry): TileStyle {
  switch (style.kind) {
    case 'grey':
      return createGreyStyle(geometry);
    case 'wireframe':
      return withWireframe(createGreyStyle(geometry), geometry);
    case 'depth':
      return createDepthStyle(geometry);
    case 'depth-wireframe':
      return withWireframe(createDepthStyle(geometry), geometry);
    case 'outlines':
      return withOutlines(createGreyStyle(geometry), geometry);
    case 'albedo':
      return createAlbedoStyle(geometry, style.image);
    case 'look':
      return { scene: style.look.scene, enter: () => style.look.enter(), dispose: () => undefined };
  }
}
