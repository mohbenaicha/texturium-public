import { matchBaseMaterials, type BaseMaterialTable, type Component, type Embedder, type MaterialMatch } from '../../materialMasks';

export interface MaskMatchingDeps {
  loadTable(): Promise<BaseMaterialTable>;
  /** One vector per table entry; a failure (or its absence) makes the match use keywords. */
  loadVectors?(tableLength: number): Promise<readonly Float32Array[]>;
  /** Absent when the masks package was declined: the match then uses keywords. */
  embedder?: Embedder;
  timeoutMs?: number;
}

/** Writes the matches of a set that is already stored (ProjectStore.saveMaskMatches). */
export type SaveMatches = (setId: string, matches: MaterialMatch[]) => Promise<unknown>;

export interface MaskMatching {
  /** The matches, once made; null when the material list could not be loaded. Never rejects. */
  done: Promise<MaterialMatch[] | null>;
  ready(): MaterialMatch[] | null;
  /** The set is stored: its matches are written when ready (at once when they are). Only the first attach writes. */
  attach(setId: string, save: SaveMatches): void;
  /** The run was cancelled or its set deleted: a result that is not yet written is dropped. */
  cancel(): void;
}

const NO_EMBEDDER: Embedder = {
  embed: async () => {
    throw new Error('No embedder');
  },
};

/**
 * mask-generation R12: starts matching each described component to a base material in the background, the moment describe has answered. It never
 * delays or fails the run; the result is written into the stored set through the patch call, also after the set is open.
 */
export function startMaskMatching(components: ReadonlyArray<Component>, deps: MaskMatchingDeps): MaskMatching {
  let result: MaterialMatch[] | null = null;
  let cancelled = false;
  let target: { setId: string; save: SaveMatches } | null = null;
  let written = false;

  const writeIfReady = (): void => {
    if (cancelled || written || result === null || target === null) return;
    written = true;
    void Promise.resolve(target.save(target.setId, result)).catch(() => undefined); // a failed write only leaves the matches to be made at Bake
  };

  const done = (async (): Promise<MaterialMatch[] | null> => {
    try {
      const table = await deps.loadTable();
      let vectors: readonly Float32Array[] | null = null;
      try {
        vectors = (await deps.loadVectors?.(table.length)) ?? null;
      } catch {
        vectors = null;
      }
      const texts = components.map((component) => `${component.name} ${component.description}`.trim());
      const matches = await matchBaseMaterials({ texts, table, vectors, embedder: deps.embedder ?? NO_EMBEDDER, ...(deps.timeoutMs === undefined ? {} : { timeoutMs: deps.timeoutMs }) });
      result = matches;
      writeIfReady();
      return matches;
    } catch {
      return null;
    }
  })();

  return {
    done,
    ready: () => result,
    attach(setId, save) {
      if (target !== null) return;
      target = { setId, save };
      writeIfReady();
    },
    cancel() {
      cancelled = true;
    },
  };
}
