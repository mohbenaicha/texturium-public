// Error and result types shared by the whole engine (specs/projection/engine/contracts.md, EngineError).
export type EngineErrorCode =
  | 'webgl2-unsupported'
  | 'float-targets-missing'
  | 'model-invalid'
  | 'no-uvs'
  | 'aspect-mismatch'
  | 'atlas-size-unsupported'
  | 'out-of-memory'
  | 'context-lost'
  | 'aborted'
  | 'session-active'
  | 'internal';

export interface EngineError {
  code: EngineErrorCode;
  message: string;
  detail?: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: EngineError };
