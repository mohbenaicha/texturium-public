import { proxy, wrap } from 'comlink';
// The xatlasjs browser build is itself a classic Web Worker script (comlink-exposed); Vite serves both files as assets.
import xatlasWorkerUrl from 'xatlasjs/dist/xatlas.js?url';
import xatlasWasmUrl from 'xatlasjs/dist/xatlas.wasm?url';
import type { ProgressHooks } from '../hooks';
import { unwrapMesh, type UnwrapOutput, type UnwrapRequest, type XAtlasApi } from './unwrapMesh';

// xatlas progress modes, in the order it reports them (counter runs 0-100 within each).
const PHASES = ['Adding mesh', 'Computing charts', 'Packing charts', 'Building output mesh'] as const;

type RemoteXAtlasConstructor = new (onLoad: unknown, locateFile: unknown, onProgress: unknown) => Promise<XAtlasApi>;

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('Aborted', 'AbortError');
}

// Runs xatlas in a fresh Web Worker per call; aborting terminates the worker.
export async function runUnwrapInXAtlasWorker(request: UnwrapRequest, hooks: ProgressHooks): Promise<UnwrapOutput> {
  hooks.signal?.throwIfAborted();
  const worker = new Worker(xatlasWorkerUrl);
  try {
    const aborted = new Promise<never>((_, reject) => {
      hooks.signal?.addEventListener('abort', () => reject(abortReason(hooks.signal!)), { once: true });
    });
    const unwrap = (async () => {
      let markLoaded: () => void = () => {};
      const loaded = new Promise<void>((resolve) => {
        markLoaded = resolve;
      });
      const RemoteApi = wrap(worker) as unknown as RemoteXAtlasConstructor;
      const api = await new RemoteApi(
        proxy(() => markLoaded()),
        proxy(() => xatlasWasmUrl),
        proxy((mode: number, counter: number) => {
          const phase = PHASES[mode] ?? 'Unwrapping';
          hooks.onProgress?.({ phase, fraction: Math.min(1, (mode + counter / 100) / PHASES.length) });
        }),
      );
      await loaded;
      return unwrapMesh(api, request);
    })();
    return await Promise.race([unwrap, aborted]);
  } finally {
    worker.terminate();
  }
}
