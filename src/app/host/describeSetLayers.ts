import type { LayerViewSnapshot } from '../../projection/mode';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';

export interface SetLayerViews {
  layers: LayerViewSnapshot[];
}

// Mode R4, R27: what the engine session cannot tell the mode about a set's core views: the way each camera looks and its picture (by
// layer number, from useLayerPictures; none until it is made). Auxiliary views are never part of it.
export function describeSetLayers(set: SavedSetRecord, pictureUrls: readonly (string | null)[]): SetLayerViews {
  const core = set.cameras
    .filter((camera) => camera.role === 'core' && camera.layerIndex !== undefined)
    .sort((a, b) => (a.layerIndex ?? 0) - (b.layerIndex ?? 0));
  const layers = core.map(({ name, position, target, layerIndex }): LayerViewSnapshot => ({
    name, // custom-cameras R24
    pictureUrl: pictureUrls[layerIndex ?? 0] ?? null,
    viewDirection: { x: target[0] - position[0], y: target[1] - position[1], z: target[2] - position[2] },
  }));
  return { layers };
}
