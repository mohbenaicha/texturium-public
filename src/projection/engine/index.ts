// Public surface of the projection engine. Filled in by tasks T1-T11 (specs/projection/engine/contracts.md).
export { checkGpuSupport } from './capability/checkGpuSupport';
export type { FloatTargets, GpuSupport } from './capability/checkGpuSupport';
export type { EngineError, EngineErrorCode, Result } from './errors';
export type { ProgressHooks, ProgressUpdate } from './hooks';
export { loadModel } from './model/loadModel';
export { ensureUvs } from './model/ensureUvs';
export { captureAtlas } from './capture/captureAtlas';
export { validateReturned } from './capture/validateReturned';
export type { AtlasRecord, CameraRecord, CapturedAtlas, CropRect, ReturnedImageRecord } from './capture/captureTypes';
export { chooseCameras } from './rig/chooseCameras';
export { DEFAULT_SELECTION_OPTIONS } from './rig/rigTypes';
export type { RigCameraRecord, SelectionOptions, SelectionRecord, SelectionResult } from './rig/rigTypes';
export { checkUvOverlap } from './model/checkUvOverlap';
export { requireUvs } from './model/requireUvs';
export { DEFAULT_UNWRAP_OPTIONS } from './model/modelTypes';
export type { LoadedModel, MeshRecord, UnwrapOptions, UnwrapReport, UvOverlapReport, UvSource } from './model/modelTypes';
