import { Zip, ZipPassThrough, zipSync, type Zippable } from 'fflate';
import { describe, expect, it } from 'vitest';
import { updateCrc32 } from '../../../src/projects/zip/crc32';
import { describeFailure, readZipEntries, type ZipEntry } from '../../../src/projects/zip/readZipEntries';
import { hasEndRecord } from '../../../src/projects/zip/verifyZipChecksums';
import { StoreAbort } from '../../../src/projects/storeError';
import { reject } from '../../../src/projects/zip/zipRejection';
import { streamOf } from './zipFixtures';

const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const zipOf = (entries: Zippable, level: 0 | 6 = 0): Uint8Array => zipSync(entries, { level });

/** Zips the entries in exactly this order, names repeated if given (an object cannot hold the same name twice). */
function zipInOrder(list: [string, Uint8Array][]): Uint8Array {
  const parts: Uint8Array[] = [];
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    parts.push(chunk);
  });
  for (const [name, content] of list) {
    const file = new ZipPassThrough(name);
    zip.add(file);
    file.push(content, true);
  }
  zip.end();
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** An exported project's entries in the order the format wants. */
const wellOrdered = (): Zippable => ({
  'manifest.json': text('{"app":"texture-lab"}'),
  'project.json': text('{"id":"p"}'),
  'sets/s1.json': text('{"id":"s1"}'),
  'sets/s2.json': text('{"id":"s2"}'),
  'brushTiles.bin': new Uint8Array([1, 2, 3]),
  'blobs/model.glb': new Uint8Array([9, 9, 9, 9]),
  'blobs/textures/a.png': new Uint8Array([5]),
});

async function readAll(zip: Uint8Array, pieceSize = 4096, onEntry?: (entry: ZipEntry) => Promise<void>) {
  const entries: ZipEntry[] = [];
  const outcome = await readZipEntries(streamOf(zip, pieceSize), async (entry) => {
    entries.push(entry);
    await onEntry?.(entry);
  });
  return { entries, outcome };
}

describe('readZipEntries', () => {
  it('projects R2 hands over each entry in zip order with its kind, name, size and unpacked bytes', async () => {
    const { entries, outcome } = await readAll(zipOf(wellOrdered()));
    expect(outcome.failure).toBeUndefined();
    expect(entries.map((entry) => [entry.kind.kind, entry.name, entry.size])).toEqual([
      ['manifest', 'manifest.json', 21],
      ['project', 'project.json', 10],
      ['set', 'sets/s1.json', 11],
      ['set', 'sets/s2.json', 11],
      ['tiles', 'brushTiles.bin', 3],
      ['blob', 'blobs/model.glb', 4],
      ['blob', 'blobs/textures/a.png', 1],
    ]);
    expect(entries[2]!.kind).toEqual({ kind: 'set', setId: 's1' });
    expect(entries[6]!.kind).toEqual({ kind: 'blob', key: 'textures/a.png' });
    expect(Array.from(entries[5]!.chunks[0]!)).toEqual([9, 9, 9, 9]);
  });

  it('projects R12 reports the CRC-32 of each entry as unpacked, the zip\'s length, and a tail that ends with the end record', async () => {
    const zip = zipOf(wellOrdered());
    const { entries, outcome } = await readAll(zip);
    for (const entry of entries) expect(outcome.checksums.get(entry.name), entry.name).toBe(updateCrc32(0, entry.chunks.reduce((all, chunk) => Uint8Array.from([...all, ...chunk]), new Uint8Array(0))));
    expect(outcome.checksums.size).toBe(7);
    expect(outcome.sourceBytes).toBe(zip.length);
    expect(outcome.open).toBe(false);
    expect(hasEndRecord(outcome.tail)).toBe(true);
    expect(Array.from(outcome.tail)).toEqual(Array.from(zip));
  });

  it('projects R12 compressed entries are unpacked too, whatever size the source stream is cut into', async () => {
    const payload = Uint8Array.from({ length: 50_000 }, (_, index) => (index * 31) % 7);
    const zip = zipOf({ 'manifest.json': text('{}'), 'blobs/big.bin': payload }, 6);
    for (const pieceSize of [7, 4096, zip.length]) {
      const { entries, outcome } = await readAll(zip, pieceSize);
      expect(outcome.failure, String(pieceSize)).toBeUndefined();
      expect(entries[1]!.size).toBe(50_000);
      expect(outcome.checksums.get('blobs/big.bin')).toBe(updateCrc32(0, payload));
    }
  });

  it('projects R12 an entry is fully handled before the next one is given', async () => {
    const order: string[] = [];
    await readAll(zipOf(wellOrdered()), 4096, async (entry) => {
      order.push(`start ${entry.name}`);
      await new Promise((resolve) => setTimeout(resolve, 1));
      order.push(`end ${entry.name}`);
    });
    expect(order.slice(0, 4)).toEqual(['start manifest.json', 'end manifest.json', 'start project.json', 'end project.json']);
    expect(order).toHaveLength(14);
  });

  it('projects R12 a handler that rejects stops the reading with that rejection and later entries are not handled', async () => {
    const { entries, outcome } = await readAll(zipOf(wellOrdered()), 4096, async (entry) => {
      if (entry.kind.kind === 'project') reject('The project is not valid.', 'schema-too-new');
    });
    expect(outcome.failure).toEqual({ code: 'schema-too-new', message: 'The project is not valid.' });
    expect(entries.map((entry) => entry.name)).toEqual(['manifest.json', 'project.json']);
  });

  it('projects R12 a handler that throws something else gives a corrupt failure with the default reason', async () => {
    const { outcome } = await readAll(zipOf(wellOrdered()), 4096, async () => {
      throw new Error('boom');
    });
    expect(outcome.failure).toEqual({ code: 'corrupt', message: 'The zip could not be imported.' });
  });

  it('projects R12 an entry that does not belong, such as a file outside the known folders or a path with .., is refused by name', async () => {
    const stray = await readAll(zipOf({ 'manifest.json': text('{}'), 'notes.txt': text('hi') }));
    expect(stray.outcome.failure).toEqual({ code: 'corrupt', message: 'The zip has an entry that does not belong: "notes.txt".' });
    const escaping = await readAll(zipOf({ 'manifest.json': text('{}'), 'blobs/../evil.bin': text('x') }));
    expect(escaping.outcome.failure?.message).toContain('does not belong');
    expect(escaping.entries.map((entry) => entry.name)).not.toContain('blobs/../evil.bin');
  });

  it('projects R12 a long entry name is shortened in the reason', async () => {
    const name = `${'n'.repeat(80)}.txt`;
    const { outcome } = await readAll(zipOf({ 'manifest.json': text('{}'), [name]: text('x') }));
    expect(outcome.failure?.message).toBe(`The zip has an entry that does not belong: "${'n'.repeat(60)}...".`);
  });

  it('projects R12 a zip whose first entry is not the manifest is refused', async () => {
    const { entries, outcome } = await readAll(zipOf({ 'project.json': text('{}'), 'manifest.json': text('{}') }));
    expect(outcome.failure).toEqual({ code: 'corrupt', message: 'The zip does not start with its manifest.' });
    expect(entries).toEqual([]);
  });

  it('projects R12 entries out of order are refused: a blob before a set, or a set after the tiles', async () => {
    const blobFirst = await readAll(zipOf({ 'manifest.json': text('{}'), 'blobs/a.bin': text('x'), 'sets/s1.json': text('{}') }));
    expect(blobFirst.outcome.failure?.message).toBe('"sets/s1.json" is out of order in the zip.');
    const setAfterTiles = await readAll(zipOf({ 'manifest.json': text('{}'), 'brushTiles.bin': text('x'), 'sets/s1.json': text('{}') }));
    expect(setAfterTiles.outcome.failure?.message).toBe('"sets/s1.json" is out of order in the zip.');
  });

  it('projects R12 sets and blobs may repeat, but the project, the tiles and the manifest may each come once', async () => {
    const repeated = await readAll(zipOf({ 'manifest.json': text('{}'), 'sets/a.json': text('{}'), 'sets/b.json': text('{}'), 'blobs/a': text('1'), 'blobs/b': text('2') }));
    expect(repeated.outcome.failure).toBeUndefined();
    expect(repeated.entries).toHaveLength(5);
    for (const once of ['manifest.json', 'project.json', 'brushTiles.bin']) {
      const list: [string, Uint8Array][] = [['manifest.json', text('{}')], ...(once === 'manifest.json' ? [] : [[once, text('1')] as [string, Uint8Array]]), [once, text('2')]];
      const twice = await readAll(zipInOrder(list));
      expect(twice.outcome.failure?.message, once).toBe(`"${once}" is out of order in the zip.`);
    }
  });

  it('projects R12 the same set or blob listed twice is refused', async () => {
    const setTwice = await readAll(zipInOrder([['manifest.json', text('{}')], ['sets/a.json', text('1')], ['sets/a.json', text('2')]]));
    expect(setTwice.outcome.failure).toEqual({ code: 'corrupt', message: 'The zip has "sets/a.json" twice.' });
    const blobTwice = await readAll(zipInOrder([['manifest.json', text('{}')], ['blobs/a', text('1')], ['blobs/a', text('2')]]));
    expect(blobTwice.outcome.failure?.message).toBe('The zip has "blobs/a" twice.');
  });

  it('projects R12 a record entry larger than the record limit is refused by its size', async () => {
    const huge = new Uint8Array(64 * 1024 * 1024 + 1);
    const { outcome } = await readAll(zipOf({ 'manifest.json': text('{}'), 'project.json': huge }, 6), 1 << 20);
    expect(outcome.failure).toEqual({ code: 'corrupt', message: '"project.json" in the zip is too large.' });
  });

  it('projects R12 a zip with more entries than the limit is refused', async () => {
    const many: Zippable = { 'manifest.json': text('{}') };
    for (let index = 0; index < 5000; index += 1) many[`blobs/f${index}`] = new Uint8Array(0);
    const { outcome } = await readAll(zipOf(many), 1 << 20);
    expect(outcome.failure).toEqual({ code: 'corrupt', message: 'The zip has too many entries.' });
  });

  it('projects R12 a zip that stops in the middle of an entry reports the entry as still open and gives no failure of its own', async () => {
    const zip = zipOf({ 'manifest.json': text('{}'), 'blobs/big.bin': new Uint8Array(20_000).fill(3) });
    const { entries, outcome } = await readAll(zip.subarray(0, 10_000));
    expect(outcome.open).toBe(true);
    expect(outcome.sourceBytes).toBe(10_000);
    expect(entries.map((entry) => entry.name)).toEqual(['manifest.json']);
    expect(Array.from(outcome.checksums.keys())).toEqual(['manifest.json']);
  });

  it('projects R12 a source that fails while being read gives a corrupt failure', async () => {
    const source = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error('network down'));
      },
    });
    const outcome = await readZipEntries(source, async () => undefined);
    expect(outcome.failure).toEqual({ code: 'corrupt', message: 'The zip could not be read.' });
  });

  it('projects R12 an empty source gives no entries, no failure and an empty tail', async () => {
    const { entries, outcome } = await readAll(new Uint8Array(0));
    expect(entries).toEqual([]);
    expect(outcome).toMatchObject({ failure: undefined, sourceBytes: 0, open: false });
    expect(outcome.tail).toHaveLength(0);
  });
});

describe('describeFailure', () => {
  it('projects R12 a StoreAbort keeps its own store error', () => {
    try {
      reject('This zip was made by a newer version.', 'schema-too-new');
    } catch (error) {
      expect(error).toBeInstanceOf(StoreAbort);
      expect(describeFailure(error)).toEqual({ code: 'schema-too-new', message: 'This zip was made by a newer version.' });
    }
    expect.assertions(2);
  });

  it('projects R12 a string becomes the reason of a corrupt error, and anything else gets the fallback', () => {
    expect(describeFailure('The zip is damaged.')).toEqual({ code: 'corrupt', message: 'The zip is damaged.' });
    expect(describeFailure(new Error('x'))).toEqual({ code: 'corrupt', message: 'The zip could not be imported.' });
    expect(describeFailure(undefined, 'custom reason')).toEqual({ code: 'corrupt', message: 'custom reason' });
  });
});
