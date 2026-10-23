import type { LayerViewSnapshot } from '../../projection/mode';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';

export interface SetLayerViews {
  layers: LayerViewSnapshot[];
  auxCount: number;
}

// Mode R4, R27: what the engine session cannot tell the mode about a set's views: the way each core camera looks, and how many aux views there are.
// The row pictures are plain boxes until the layer images exist (R4 allows it).
export function describeSetLayers(set: SavedSetRecord): SetLayerViews {
  const core = set.cameras
    .filter((camera) => camera.role === 'core' && camera.layerIndex !== undefined)
    .sort((a, b) => (a.layerIndex ?? 0) - (b.layerIndex ?? 0));
  const layers = core.map(({ position, target }): LayerViewSnapshot => ({
    thumbnailUrl: null,
    viewDirection: { x: target[0] - position[0], y: target[1] - position[1], z: target[2] - position[2] },
  }));
  return { layers, auxCount: set.cameras.filter((camera) => camera.role === 'aux').length };
}
