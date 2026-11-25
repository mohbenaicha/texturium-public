import { describe, expect, it, vi } from 'vitest';
import { startMaskBakeSession, type SessionWorkerLike } from '../../../src/app/masks/MaskBakeSessionClient';
import { bakeNamedMasks } from '../../../src/materialMasks/bake/bakeMasks';
import { dilateGutterPlanes } from '../../../src/materialMasks/bake/dilateGutter';
import { applyMapResult } from '../../../src/materialMasks/bake/mapResult';
import { rowsToBake } from '../../../src/materialMasks';
import { createSessionHost, type SessionReply, type SessionRequest } from '../../../src/materialMasks/worker/bakeSessionHost';
import { rasterizeIslandCoverage } from '../../../src/uvCoverage/rasterizeIslandCoverage';
import { greyPlane, labelIslandGrid, makeIslandMesh, makeRecord, seededRandom } from '../../support/maskBakeFixtures';

const SIDE = 64;

/** A Worker whose other end is the real session host; messages are delivered asynchronously, in order. */
function fakeWorker(options: { failEdits?: boolean } = {}) {
  const sent: Array<{ message: SessionRequest; transfer: Transferable[] }> = [];
  const worker: SessionWorkerLike & { terminated: boolean } = {
    terminated: false,
    onmessage: null,
    onerror: null,
    postMessage(message, transfer = []) {
      sent.push({ message: message as SessionRequest, transfer });
      queueMicrotask(() => {
        if (worker.terminated) return;
        if (options.failEdits && (message as SessionRequest).kind === 'edit') {
          worker.onmessage?.({ data: { kind: 'failed', editId: (message as { editId: number }).editId, message: 'broken' } satisfies SessionReply });
          return;
        }
        host.handle(message as SessionRequest);
      });
    },
    terminate() {
      worker.terminated = true;
    },
  };
  const host = createSessionHost((reply) => worker.onmessage?.({ data: reply }));
  return { worker, sent };
}

function scene() {
  const random = seededRandom(3);
  const labels = labelIslandGrid(SIDE, 4, 0.15, (cell) => cell % 4);
  const coverage = rasterizeIslandCoverage(makeIslandMesh(4, 0.15), SIDE);
  const plane = (): { width: number; height: number; channels: 1; data: Uint8Array } => ({ width: SIDE, height: SIDE, channels: 1, data: Uint8Array.from({ length: SIDE * SIDE }, () => Math.floor(random() * 256)) });
  const maps = { rough: plane(), metal: plane() };
  const record = makeRecord(4, random, 1);
  return { labels, coverage, maps, record, grey: greyPlane(SIDE, (index) => index % 200) };
}

describe('MaskBakeSessionClient (mask-bake-session R5, R6, R12)', () => {
  it('mask-bake-session R6 start moves copies of the labels, the maps and the coverage to the worker and leaves the page\'s own arrays whole', () => {
    const { labels, coverage, maps } = scene();
    const { worker, sent } = fakeWorker();
    startMaskBakeSession({ size: SIDE, labels, maps, coverage }, () => worker);
    expect(sent).toHaveLength(1);
    const start = sent[0]!.message as Extract<SessionRequest, { kind: 'start' }>;
    expect(start.labels).not.toBe(labels);
    expect(start.maps.rough).not.toBe(maps.rough.data);
    expect(start.coverage).not.toBe(coverage);
    expect(Array.from(start.labels)).toEqual(Array.from(labels));
    expect(sent[0]!.transfer).toContain(start.labels.buffer);
    expect(sent[0]!.transfer).toContain(start.maps.rough.buffer);
    expect(labels.byteLength).toBe(SIDE * SIDE); // the page's labels are not detached
    expect(maps.rough.data.byteLength).toBe(SIDE * SIDE);
  });

  it('mask-bake-session R6 an edit message holds the rows, the feather, the changed maps and labels, and no labels, maps or coverage', async () => {
    const { labels, coverage, maps, record } = scene();
    const { worker, sent } = fakeWorker();
    const session = startMaskBakeSession({ size: SIDE, labels, maps, coverage }, () => worker);
    await session.edit({ rows: rowsToBake(record.rows), feather: 1, maps: ['rough'], changedLabels: 'all' });
    const edit = sent[1]!.message as Record<string, unknown>;
    expect(Object.keys(edit).sort()).toEqual(['changedLabels', 'editId', 'feather', 'kind', 'maps', 'rows']);
    expect(sent[1]!.transfer).toEqual([]);
  });

  it('mask-bake-session R1 R6 the reply holds only the changed maps, and they equal the full bake', async () => {
    const { labels, coverage, maps, record } = scene();
    const { worker } = fakeWorker();
    const session = startMaskBakeSession({ size: SIDE, labels, maps, coverage }, () => worker);
    const got = await session.edit({ rows: rowsToBake(record.rows), feather: 1, maps: ['metal'], changedLabels: 'all' });
    expect(Object.keys(got)).toEqual(['metal']);
    const baked = bakeNamedMasks({ labels: { width: SIDE, height: SIDE, channels: 1, data: labels }, rows: rowsToBake(record.rows), feather: 1, edges: 'clamp', base: maps }, ['metal']).metal!;
    const want = dilateGutterPlanes([baked], coverage)[0]!;
    expect(got.metal!.kind).toBe('whole'); // a first edit of a map bakes every texel
    expect(Array.from(applyMapResult(maps.metal.data, SIDE, got.metal!))).toEqual(Array.from(want.data));
  });

  it('mask-bake-session R5 setGrey sends the grey (moved copy) and a null drops it', async () => {
    const { labels, maps, grey, record } = scene();
    const { worker, sent } = fakeWorker();
    const session = startMaskBakeSession({ size: SIDE, labels, maps }, () => worker);
    session.setGrey(grey);
    session.setGrey(null);
    await session.edit({ rows: rowsToBake(record.rows), feather: 0, maps: ['rough'], changedLabels: 'all' });
    expect(sent.map((entry) => entry.message.kind)).toEqual(['start', 'setGrey', 'setGrey', 'edit']);
    const first = sent[1]!.message as { grey: Uint8Array | null };
    expect(first.grey).not.toBe(grey.data);
    expect(grey.data.byteLength).toBe(SIDE * SIDE);
    expect((sent[2]!.message as { grey: Uint8Array | null }).grey).toBeNull();
  });

  it('mask-bake-session R12 a failed reply rejects the edit, ends the worker and leaves the session dead', async () => {
    const { labels, maps, record } = scene();
    const { worker } = fakeWorker({ failEdits: true });
    const session = startMaskBakeSession({ size: SIDE, labels, maps }, () => worker);
    await expect(session.edit({ rows: rowsToBake(record.rows), feather: 0, maps: ['rough'], changedLabels: 'all' })).rejects.toThrow('broken');
    expect(worker.terminated).toBe(true);
    expect(session.alive()).toBe(false);
    await expect(session.edit({ rows: rowsToBake(record.rows), feather: 0, maps: ['rough'], changedLabels: 'all' })).rejects.toThrow();
  });

  it('mask-bake-session R12 a worker error event rejects the waiting edit and ends the worker', async () => {
    const { labels, maps, record } = scene();
    const { worker } = fakeWorker();
    worker.postMessage = vi.fn(); // never answers
    const session = startMaskBakeSession({ size: SIDE, labels, maps }, () => worker);
    const waiting = session.edit({ rows: rowsToBake(record.rows), feather: 0, maps: ['rough'], changedLabels: 'all' });
    worker.onerror?.({ message: 'crash' });
    await expect(waiting).rejects.toThrow();
    expect(worker.terminated).toBe(true);
  });

  it('mask-bake-session R5 end tells the worker and terminates it, and is safe to call twice', () => {
    const { labels, maps } = scene();
    const { worker, sent } = fakeWorker();
    const session = startMaskBakeSession({ size: SIDE, labels, maps }, () => worker);
    session.end();
    session.end();
    expect(worker.terminated).toBe(true);
    expect(sent.filter((entry) => entry.message.kind === 'end')).toHaveLength(1);
  });

  it('mask-bake-session R12 a worker that cannot be made throws from start, so the caller falls back to the one-shot job', () => {
    const { labels, maps } = scene();
    expect(() => startMaskBakeSession({ size: SIDE, labels, maps }, () => {
      throw new Error('no worker');
    })).toThrow('no worker');
  });
});
