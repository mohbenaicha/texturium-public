import type { BakeRow, BakedMaps, MapName, PixelImage } from '../../materialMasks';
import type { SessionReply, SessionRequest } from '../../materialMasks/worker/bakeSessionHost';

/** The part of a Worker the client uses; tests give a fake. */
export interface SessionWorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

export interface SessionStartInput {
  size: number;
  labels: Uint8Array; // the page's own; the client sends a copy
  maps: BakedMaps;
  coverage?: Uint8Array;
  grey?: PixelImage;
}

export interface SessionEditInput {
  rows: BakeRow[];
  feather: number;
  maps: MapName[];
  changedLabels: number[] | 'all';
}

export interface BakeSessionHandle {
  /** The grey was added, removed or replaced (null drops it). */
  setGrey(grey: PixelImage | null): void;
  /** Bakes the named maps; rejects when the session failed (the caller then bakes with the one-shot job). */
  edit(input: SessionEditInput): Promise<Partial<BakedMaps>>;
  alive(): boolean;
  end(): void;
}

/**
 * Mask-bake-session R5, R6, R12: the page side of one bake session. It starts the worker with copies of the labels, the maps, the coverage and the grey (moved, so the page keeps its
 * own), then sends an edit as the rows, the feather and the changed maps and labels only, and receives fresh copies of the changed maps. A failure or a worker error ends the worker and
 * the session; every later call rejects, and the caller starts a new session at the next edit. Throws when the worker cannot be made.
 */
export function startMaskBakeSession(start: SessionStartInput, createWorker: () => SessionWorkerLike): BakeSessionHandle {
  const worker = createWorker();
  let alive = true;
  let nextEdit = 0;
  const waiting = new Map<number, { resolve(maps: Partial<BakedMaps>): void; reject(error: Error): void }>();

  const send = (message: SessionRequest, copies: Uint8Array[] = []): void => worker.postMessage(message, copies.map((bytes) => bytes.buffer as ArrayBuffer));
  const die = (reason: string): void => {
    if (!alive) return;
    alive = false;
    worker.terminate();
    for (const entry of waiting.values()) entry.reject(new Error(reason));
    waiting.clear();
  };

  worker.onmessage = (event) => {
    const reply = event.data as SessionReply;
    if (reply.kind === 'failed') {
      const entry = reply.editId === undefined ? undefined : waiting.get(reply.editId);
      die(reply.message);
      entry?.reject(new Error(reply.message));
      return;
    }
    const entry = waiting.get(reply.editId);
    if (entry === undefined) return;
    waiting.delete(reply.editId);
    const maps: Partial<BakedMaps> = {};
    for (const which of ['rough', 'metal'] as const) {
      const data = reply.maps[which];
      if (data !== undefined) maps[which] = { width: start.size, height: start.size, channels: 1, data };
    }
    entry.resolve(maps);
  };
  worker.onerror = () => die('The bake session worker failed.');

  let labels: Uint8Array, rough: Uint8Array, metal: Uint8Array, coverage: Uint8Array | undefined, grey: Uint8Array | undefined;
  try {
    labels = start.labels.slice();
    rough = start.maps.rough.data.slice();
    metal = start.maps.metal.data.slice();
    coverage = start.coverage?.slice();
    grey = start.grey?.data.slice();
  } catch (error) {
    worker.terminate(); // the copies failed (memory): no worker is left running
    throw error;
  }
  send({ kind: 'start', size: start.size, labels, maps: { rough, metal }, ...(coverage === undefined ? {} : { coverage }), ...(grey === undefined ? {} : { grey }) }, [labels, rough, metal, ...(coverage === undefined ? [] : [coverage]), ...(grey === undefined ? [] : [grey])]);

  return {
    setGrey(next) {
      if (!alive) return;
      const bytes = next === null ? null : next.data.slice();
      send({ kind: 'setGrey', grey: bytes }, bytes === null ? [] : [bytes]);
    },
    edit(input) {
      if (!alive) return Promise.reject(new Error('The bake session has ended.'));
      nextEdit += 1;
      const editId = nextEdit;
      return new Promise<Partial<BakedMaps>>((resolve, reject) => {
        waiting.set(editId, { resolve, reject });
        send({ kind: 'edit', editId, rows: input.rows, feather: input.feather, maps: input.maps, changedLabels: input.changedLabels });
      });
    },
    alive: () => alive,
    end() {
      if (!alive) return;
      send({ kind: 'end' });
      die('The bake session has ended.');
    },
  };
}
