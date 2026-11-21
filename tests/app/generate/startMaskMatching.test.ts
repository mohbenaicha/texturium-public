import { describe, expect, it, vi } from 'vitest';
import type { Component, Embedder, MaterialMatch } from '../../../src/materialMasks';
import { parseBaseMaterials } from '../../../src/materialMasks/table/baseMaterials';
import { startMaskMatching, type MaskMatchingDeps } from '../../../src/app/generate/startMaskMatching';

const TABLE = parseBaseMaterials({ 'Oak Wood': [0.7, 0, [120, 80, 40]], Steel: [0.3, 1, [190, 190, 195]], 'Brick Wall': [0.9, 0, [150, 60, 50]] });
const VECTORS = [Float32Array.of(1, 0, 0), Float32Array.of(0, 1, 0), Float32Array.of(0, 0, 1)];
const components: Component[] = [
  { name: 'Wood trim', description: 'oak wood planks', location: 'front: base' },
  { name: 'Metal band', description: 'steel', location: 'top: rim' },
];
const vectorFor = (text: string) => (text.includes('steel') ? Float32Array.of(0, 1, 0) : Float32Array.of(1, 0, 0));
const embedder: Embedder = { embed: async (texts) => texts.map(vectorFor) };

function deps(patch: Partial<MaskMatchingDeps> = {}): MaskMatchingDeps {
  return { loadTable: async () => TABLE, loadVectors: async () => VECTORS, embedder, ...patch };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('startMaskMatching (mask-generation R12)', () => {
  it('mask-generation R12 with the vectors and the embedder each component is matched by meaning, one match per component', async () => {
    const matching = startMaskMatching(components, deps());
    const matches = await matching.done;
    expect(matches?.map((match) => match.material)).toEqual(['Oak Wood', 'Steel']);
    expect(matches?.every((match) => match.kind === 'embedding')).toBe(true);
  });

  it('mask-generation R12 an embedder that fails leaves the keyword match, with no error', async () => {
    const failing: Embedder = {
      embed: async () => {
        throw new Error('no model');
      },
    };
    const matches = await startMaskMatching(components, deps({ embedder: failing })).done;
    expect(matches).toHaveLength(2);
    expect(matches?.every((match) => match.kind === 'keyword')).toBe(true);
  });

  it('mask-generation R12 an embedder that does not answer in time leaves the keyword match', async () => {
    const stuck: Embedder = { embed: () => new Promise(() => undefined) };
    const matches = await startMaskMatching(components, deps({ embedder: stuck, timeoutMs: 5 })).done;
    expect(matches?.every((match) => match.kind === 'keyword')).toBe(true);
  });

  it('mask-generation R12 a table that cannot be loaded gives no matches and never rejects', async () => {
    const matching = startMaskMatching(
      components,
      deps({
        loadTable: async () => {
          throw new Error('missing');
        },
      }),
    );
    await expect(matching.done).resolves.toBeNull();
    expect(matching.ready()).toBeNull();
  });

  it('mask-generation R12 the matches are written to the set once ready, when the set is attached before they are', async () => {
    let release: (vectors: Float32Array[]) => void = () => undefined;
    const matching = startMaskMatching(components, deps({ loadVectors: () => new Promise((resolve) => { release = resolve; }) }));
    const save = vi.fn<(setId: string, matches: MaterialMatch[]) => Promise<undefined>>(async () => undefined);
    matching.attach('set-1', save);
    expect(save).not.toHaveBeenCalled();
    await settle(); // the table is loaded and the vectors are asked for
    release(VECTORS);
    await matching.done;
    await settle();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![0]).toBe('set-1');
    expect(save.mock.calls[0]![1]).toHaveLength(2);
  });

  it('mask-generation R12 when the matches are ready first they are written at once the set is attached, and exactly once', async () => {
    const matching = startMaskMatching(components, deps());
    await matching.done;
    expect(matching.ready()).toHaveLength(2);
    const save = vi.fn(async () => undefined);
    matching.attach('set-1', save);
    matching.attach('set-1', save);
    await settle();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('mask-generation R12 a result that arrives after the set was deleted or the run cancelled is dropped', async () => {
    let release: (vectors: Float32Array[]) => void = () => undefined;
    const matching = startMaskMatching(components, deps({ loadVectors: () => new Promise((resolve) => { release = resolve; }) }));
    const save = vi.fn(async () => undefined);
    matching.attach('set-1', save);
    matching.cancel();
    await settle();
    release(VECTORS);
    await matching.done;
    await settle();
    expect(save).not.toHaveBeenCalled();
  });

  it('mask-generation R12 a failing write never fails the run: it is swallowed', async () => {
    const matching = startMaskMatching(components, deps());
    await matching.done;
    const save = vi.fn(async () => {
      throw new Error('store closed');
    });
    expect(() => matching.attach('set-1', save)).not.toThrow();
    await settle();
    expect(save).toHaveBeenCalledTimes(1);
  });
});
