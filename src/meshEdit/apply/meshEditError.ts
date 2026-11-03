export type MeshEditErrorCode = 'extension-lost' | 'materials-changed' | 'export-failed' | 'store-failed' | 'no-original' | 'all-hidden';

export interface MeshEditError {
  code: MeshEditErrorCode;
  message: string; // plain words for the person using the app
}

export type MeshEditResult<T> = { ok: true; value: T } | { ok: false; error: MeshEditError };

export const meshEditFailure = (code: MeshEditErrorCode, message: string): { ok: false; error: MeshEditError } => ({ ok: false, error: { code, message } });
