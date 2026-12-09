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
  | 'image-unreadable'
  | 'view-empty' // a view the user framed sees none of the model (generation/custom-cameras R11)
  | 'internal';

export interface EngineError {
  code: EngineErrorCode;
  message: string;
  detail?: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: EngineError };

// A failed Result; `cause` (an Error or anything thrown) becomes the detail text.
export function engineFailure(code: EngineErrorCode, message: string, cause?: unknown): { ok: false; error: EngineError } {
  return { ok: false, error: { code, message, ...(cause === undefined ? {} : { detail: cause instanceof Error ? cause.message : String(cause) }) } };
}
