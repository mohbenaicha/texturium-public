import layerProjectionGlsl from './shaders/layerProjection.glsl?raw';
import viewProjectionGlsl from './shaders/viewProjection.glsl?raw';

// What a shader that projects through layers puts in front of its own source (view-projection R5).
export const LAYER_PROJECTION_GLSL = `${viewProjectionGlsl}\n${layerProjectionGlsl}`;
