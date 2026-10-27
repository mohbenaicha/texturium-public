import { describe, expect, it } from 'vitest';
import { SCHEMA_TOO_OLD_MESSAGE } from '../../../src/projects/records/migrateProjectRecord';
import { PROJECT_SCHEMA_VERSION } from '../../../src/projects/records/projectRecords';
import type { ZipEntry } from '../../../src/projects/zip/readZipEntries';
import { concatEntryBytes, parseJsonEntry, readManifestEntry } from '../../../src/projects/zip/zipEntryContent';
import { StoreAbort } from '../../../src/projects/storeError';

const encode = (value: string | Uint8Array): Uint8Array => (typeof value === 'string' ? new TextEncoder().encode(value) : value);

/** An entry holding these chunks, as the reader would hand it over. */
function entryOf(name: string, ...chunks: (string | Uint8Array)[]): ZipEntry {
  const parts = chunks.map(encode);
  return { kind: { kind: 'manifest' }, name, chunks: parts, size: parts.reduce((sum, part) => sum + part.length, 0), crc: 0 };
}

const manifestJson = (overrides: Record<string, unknown> = {}): string =>
  JSON.stringify({ app: 'texture-lab', schemaVersion: PROJECT_SCHEMA_VERSION, exportedAt: '2026-10-18T10:00:00.000Z', projectId: 'p1', files: [{ path: 'project.json', bytes: 120 }], ...overrides });

/** The store error a function rejects with, or undefined when it does not. */
function rejectionOf(work: () => unknown) {
  try {
    work();
  } catch (error) {
    if (error instanceof StoreAbort) return error.storeError;
    throw error;
  }
  return undefined;
}

describe('concatEntryBytes', () => {
  it('projects R12 joins the chunks in order into one array of the entry\'s size', () => {
    const joined = concatEntryBytes(entryOf('a', new Uint8Array([1, 2]), new Uint8Array([3]), new Uint8Array(0), new Uint8Array([4, 5])));
    expect(Array.from(joined)).toEqual([1, 2, 3, 4, 5]);
  });

  it('projects R12 an entry with no chunks is an empty array', () => {
    expect(concatEntryBytes(entryOf('a'))).toHaveLength(0);
  });
});

describe('parseJsonEntry', () => {
  it('projects R12 parses a JSON object, including one split over several chunks', () => {
    expect(parseJsonEntry(entryOf('project.json', '{"id":', '"p1"}'))).toEqual({ id: 'p1' });
  });

  it('projects R12 reads UTF-8 text such as accents when a character is split between chunks', () => {
    const bytes = encode('{"name":"clé"}');
    const cut = bytes.length - 3; // between the two bytes of é (0xC3, 0xA9)
    expect(parseJsonEntry(entryOf('project.json', bytes.slice(0, cut), bytes.slice(cut)))).toEqual({ name: 'clé' });
  });

  it('projects R12 anything but an object (an array, a number, null, text that is not JSON, empty) is refused naming the entry', () => {
    for (const content of ['[1]', '5', 'null', '"text"', 'not json', '']) {
      expect(rejectionOf(() => parseJsonEntry(entryOf('project.json', content))), content).toEqual({ code: 'corrupt', message: '"project.json" in the zip is not readable.' });
    }
  });

  it('projects R12 bytes that are not valid UTF-8 are refused rather than repaired', () => {
    const invalid = new Uint8Array([0x7b, 0x22, 0x61, 0x22, 0x3a, 0x22, 0xff, 0x22, 0x7d]);
    expect(rejectionOf(() => parseJsonEntry(entryOf('sets/s1.json', invalid)))?.message).toBe('"sets/s1.json" in the zip is not readable.');
  });

  it('projects R12 a long entry name is shortened in the reason', () => {
    const name = `sets/${'s'.repeat(70)}.json`;
    expect(rejectionOf(() => parseJsonEntry(entryOf(name, '[]')))?.message).toBe(`"${name.slice(0, 60)}..." in the zip is not readable.`);
  });
});

describe('readManifestEntry', () => {
  it('projects R12 a manifest of this app and version is returned as it was written', () => {
    const manifest = readManifestEntry(entryOf('manifest.json', manifestJson()));
    expect(manifest).toMatchObject({ app: 'texture-lab', schemaVersion: PROJECT_SCHEMA_VERSION, projectId: 'p1', files: [{ path: 'project.json', bytes: 120 }] });
  });

  it('projects R12 a manifest listing no files is accepted', () => {
    expect(readManifestEntry(entryOf('manifest.json', manifestJson({ files: [] }))).files).toEqual([]);
  });

  it('projects R12 a zip made by another app is refused', () => {
    expect(rejectionOf(() => readManifestEntry(entryOf('manifest.json', manifestJson({ app: 'other-app' }))))).toEqual({ code: 'corrupt', message: 'This zip was not made by Texture Lab.' });
  });

  it('projects R12 a version that is missing, below 1, not whole or not a number is refused as having no valid version', () => {
    for (const schemaVersion of [undefined, 0, -1, 1.5, '1', null]) {
      expect(rejectionOf(() => readManifestEntry(entryOf('manifest.json', manifestJson({ schemaVersion })))), String(schemaVersion)).toEqual({ code: 'corrupt', message: 'The zip\'s manifest has no valid version.' });
    }
  });

  it('projects R12 a zip from a newer version is refused as schema-too-new, while the current version is accepted', () => {
    const newer = rejectionOf(() => readManifestEntry(entryOf('manifest.json', manifestJson({ schemaVersion: PROJECT_SCHEMA_VERSION + 1 }))));
    expect(newer).toEqual({ code: 'schema-too-new', message: 'This zip was made by a newer version of Texture Lab.' });
    expect(rejectionOf(() => readManifestEntry(entryOf('manifest.json', manifestJson({ schemaVersion: PROJECT_SCHEMA_VERSION }))))).toBeUndefined();
  });

  it('textures R22 a zip of a project made before pictures existed (version 1) is refused as schema-too-old with the delete message', () => {
    const older = rejectionOf(() => readManifestEntry(entryOf('manifest.json', manifestJson({ schemaVersion: 1 }))));
    expect(older).toEqual({ code: 'schema-too-old', message: SCHEMA_TOO_OLD_MESSAGE });
  });

  it('projects R12 a manifest with no project id, no file list or a file list over the entry limit is damaged', () => {
    const tooMany = Array.from({ length: 5001 }, (_, index) => ({ path: `blobs/${index}`, bytes: 1 }));
    for (const overrides of [{ projectId: undefined }, { projectId: 4 }, { files: undefined }, { files: 'none' }, { files: tooMany }]) {
      expect(rejectionOf(() => readManifestEntry(entryOf('manifest.json', manifestJson(overrides)))), JSON.stringify(overrides).slice(0, 30)).toEqual({ code: 'corrupt', message: 'The zip\'s manifest is damaged.' });
    }
  });

  it('projects R12 a file item with no path, a non-text path, or a byte count that is negative, fractional or not a number is damaged', () => {
    const bad: unknown[] = [null, 'project.json', {}, { path: 5, bytes: 1 }, { path: 'a', bytes: -1 }, { path: 'a', bytes: 1.5 }, { path: 'a', bytes: '1' }, { path: 'a' }];
    for (const item of bad) {
      expect(rejectionOf(() => readManifestEntry(entryOf('manifest.json', manifestJson({ files: [{ path: 'ok', bytes: 0 }, item] })))), JSON.stringify(item)).toEqual({ code: 'corrupt', message: 'The zip\'s manifest is damaged.' });
    }
    expect(rejectionOf(() => readManifestEntry(entryOf('manifest.json', manifestJson({ files: [{ path: 'a', bytes: 0 }] }))))).toBeUndefined();
  });

  it('projects R12 a manifest that is not a JSON object is refused as not readable', () => {
    expect(rejectionOf(() => readManifestEntry(entryOf('manifest.json', '[]')))?.message).toBe('"manifest.json" in the zip is not readable.');
  });
});
