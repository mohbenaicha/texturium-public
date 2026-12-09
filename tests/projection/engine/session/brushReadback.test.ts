import { describe, expect, it } from 'vitest';
import { BrushReadback } from '../../../../src/projection/engine/session/brushReadback';
import { BrushTileMirror } from '../../../../src/projection/engine/session/brushTileMirror';
import type { PixelRect } from '../../../../src/projection/engine/weights/brushPass';
import type { TileKey } from '../../../../src/projection/engine/weights/undoStack';

const MAP_PX = 128;
const NEUTRAL = 0x3c00;
const WHOLE: PixelRect = { x0: 0, y0: 0, x1: MAP_PX, y1: MAP_PX };

// Maps whose layers hold one value everywhere; a rectangle read arrives only when `deliver` is called.
function fakeMaps() {
  const layers = new Array<number>(6).fill(NEUTRAL);
  const waiting: (() => void)[] = [];
  const failing: (() => void)[] = [];
  let lost = false;
  let directReads = 0;
  let reads = 0;
  return {
    layers,
    mapSizePx: MAP_PX,
    get reads() {
      return reads;
    },
    get directReads() {
      return directReads;
    },
    get issued() {
      return waiting.length;
    },
    deliver() {
      waiting.splice(0).forEach((resolve) => resolve());
    },
    readTile(key: TileKey): Uint16Array {
      if (lost) throw new Error('context lost');
      directReads += 1;
      return new Uint16Array(64 * 64).fill(layers[key.layer]!);
    },
    readRect(layer: number, rect: PixelRect) {
      const pixels = new Uint16Array((rect.x1 - rect.x0) * (rect.y1 - rect.y0) * 4).fill(layers[layer]!); // the copy is taken now
      return {
        arrived: new Promise<Uint16Array>((resolve, reject) => {
          waiting.push(() => resolve(pixels));
          failing.push(() => reject(new Error('no pixels')));
        }),
        now: () => {
          if (lost) throw new Error('context lost');
          reads += 1;
          return pixels;
        },
      };
    },
    // The context is gone: nothing can be read any more.
    lose() {
      lost = true;
      failing.splice(0).forEach((fail) => fail());
      waiting.length = 0;
    },
  };
}

type Change = { key: TileKey; before: number; after: number };

function startJob(readback: BrushReadback, layers: number[]) {
  const changes: Change[] = [];
  let done = false;
  readback.start(
    layers.map((layer) => ({ layer, rect: WHOLE })),
    (key, before, after) => changes.push({ key, before: before[0]!, after: after[0]! }),
    () => {
      done = true;
    },
  );
  return { changes, isDone: () => done };
}

async function drain(readback: BrushReadback, maps: ReturnType<typeof fakeMaps>): Promise<void> {
  let settled = false;
  void readback.settled().then(() => (settled = true));
  while (!settled) {
    maps.deliver();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

describe('BrushReadback', () => {
  it('engine R68 moves the released tiles into the CPU copy and reports each changed one', async () => {
    const maps = fakeMaps();
    const mirror = new BrushTileMirror(MAP_PX);
    const readback = new BrushReadback(() => maps, mirror);
    maps.layers[1] = 0x4000;
    const job = startJob(readback, [0, 1]);
    expect(readback.busy).toBe(true);
    await drain(readback, maps);
    expect(job.isDone()).toBe(true);
    expect(readback.busy).toBe(false);
    expect(job.changes).toHaveLength(4); // layer 0 did not change
    expect(job.changes[0]).toMatchObject({ before: NEUTRAL, after: 0x4000 });
    expect(mirror.keysOfLayer(1)).toHaveLength(4);
    expect(maps.directReads).toBe(0);
  });

  it('engine R68 a tile asked for early is read on its own and not overwritten by the late copy', async () => {
    const maps = fakeMaps();
    const mirror = new BrushTileMirror(MAP_PX);
    const readback = new BrushReadback(() => maps, mirror);
    maps.layers[0] = 0x4000;
    const job = startJob(readback, [0]);
    readback.resolve([{ layer: 0, tx: 1, ty: 1 }]);
    expect(maps.directReads).toBe(0); // from the copy already asked for
    expect(mirror.read({ layer: 0, tx: 1, ty: 1 })[0]).toBe(0x4000);
    mirror.set({ layer: 0, tx: 1, ty: 1 }, new Uint16Array(64 * 64).fill(0x3800)); // a stroke wrote it since
    await drain(readback, maps);
    expect(mirror.read({ layer: 0, tx: 1, ty: 1 })[0]).toBe(0x3800);
    expect(job.changes).toHaveLength(4);
  });

  it('engine R67 a second release first takes the first one\'s remaining copies, so each entry keeps its own tiles', async () => {
    const maps = fakeMaps();
    const mirror = new BrushTileMirror(MAP_PX);
    const readback = new BrushReadback(() => maps, mirror);
    maps.layers[0] = 0x4000;
    maps.layers[1] = 0x4000;
    const first = startJob(readback, [0, 1]);
    readback.issueAll(); // before the second release writes the maps
    maps.layers[1] = 0x3800;
    const second = startJob(readback, [1]);
    await drain(readback, maps);
    expect(first.changes.filter((c) => c.key.layer === 1).every((c) => c.after === 0x4000)).toBe(true);
    expect(second.changes.every((c) => c.before === 0x4000 && c.after === 0x3800)).toBe(true);
    expect(mirror.read({ layer: 1, tx: 0, ty: 0 })[0]).toBe(0x3800);
  });

  it('engine R70 finishNow brings everything across at once, as the maps were when each copy was asked for', () => {
    const maps = fakeMaps();
    const mirror = new BrushTileMirror(MAP_PX);
    const readback = new BrushReadback(() => maps, mirror);
    maps.layers[0] = 0x4000;
    const first = startJob(readback, [0]);
    readback.issueAll();
    maps.layers[0] = 0x3800; // a second release wrote the same layer
    const second = startJob(readback, [0]);
    readback.finishNow();
    expect(readback.busy).toBe(false);
    expect([first.isDone(), second.isDone()]).toEqual([true, true]);
    expect(first.changes.every((c) => c.after === 0x4000)).toBe(true);
    expect(second.changes.every((c) => c.before === 0x4000 && c.after === 0x3800)).toBe(true);
    expect(mirror.read({ layer: 0, tx: 1, ty: 1 })[0]).toBe(0x3800);
  });

  it('engine R70 a copy that cannot be read drops what is left, reports the oldest job lost and settles', async () => {
    const maps = fakeMaps();
    const mirror = new BrushTileMirror(MAP_PX);
    const errors: unknown[] = [];
    const readback = new BrushReadback(() => maps, mirror, (error) => errors.push(error));
    const lostJobs: string[] = [];
    maps.layers[0] = 0x4000;
    readback.start([{ layer: 0, rect: WHOLE }], () => {}, () => {}, { lost: () => lostJobs.push('first') });
    readback.start([{ layer: 1, rect: WHOLE }], () => {}, () => {}, { lost: () => lostJobs.push('second') });
    maps.lose();
    await readback.settled();
    expect(readback.busy).toBe(false);
    expect(lostJobs).toEqual(['first']); // undoing the oldest undoes what came after it
    expect(errors).toHaveLength(1);
    expect(mirror.keysOfLayer(0)).toEqual([]);
  });

  it('engine R68 takes only the tiles asked for', async () => {
    const maps = fakeMaps();
    const mirror = new BrushTileMirror(MAP_PX);
    const readback = new BrushReadback(() => maps, mirror);
    maps.layers[0] = 0x4000;
    readback.start([{ layer: 0, rect: WHOLE }], () => {}, () => {}, { keys: [{ layer: 0, tx: 1, ty: 0 }] });
    expect(readback.keysOfLayer(0)).toHaveLength(1);
    await drain(readback, maps);
    expect(mirror.keysOfLayer(0)).toEqual([{ layer: 0, tx: 1, ty: 0 }]);
  });

  it('engine R68 tiles asked for early take one read of their rectangle between them, never one read each', () => {
    const maps = fakeMaps();
    const readback = new BrushReadback(() => maps, new BrushTileMirror(MAP_PX));
    maps.layers[0] = 0x4000;
    startJob(readback, [0]);
    readback.resolve([{ layer: 0, tx: 0, ty: 0 }, { layer: 0, tx: 1, ty: 0 }, { layer: 0, tx: 1, ty: 1 }]);
    expect(maps.reads).toBe(1);
    expect(maps.directReads).toBe(0);
    readback.cancel();
  });

  it('engine R68 names the tiles still on their way', () => {
    const maps = fakeMaps();
    const readback = new BrushReadback(() => maps, new BrushTileMirror(MAP_PX));
    startJob(readback, [2]);
    expect(readback.keysOfLayer(2)).toHaveLength(4);
    expect(readback.keysOfLayer(0)).toHaveLength(0);
    readback.cancel();
  });

  it('engine R66 cancel drops what has not arrived and settles', async () => {
    const maps = fakeMaps();
    const mirror = new BrushTileMirror(MAP_PX);
    const readback = new BrushReadback(() => maps, mirror);
    maps.layers[0] = 0x4000;
    const job = startJob(readback, [0]);
    readback.cancel();
    await readback.settled();
    maps.deliver();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(readback.busy).toBe(false);
    expect(job.changes).toHaveLength(0);
    expect(mirror.keysOfLayer(0)).toHaveLength(0);
  });
});
