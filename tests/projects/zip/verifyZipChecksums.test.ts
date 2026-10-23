import { zipSync, type Zippable } from 'fflate';
import { describe, expect, it } from 'vitest';
import { updateCrc32 } from '../../../src/projects/zip/crc32';
import { findChecksumProblem, hasEndRecord } from '../../../src/projects/zip/verifyZipChecksums';

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const FILES: Zippable = { 'manifest.json': bytes('{}'), 'project.json': bytes('{"id":"p"}'), 'blobs/model.glb': new Uint8Array([1, 2, 3, 4]) };

/** What the unpacker would report for these files: each name with the CRC-32 of its bytes. */
const checksumsOf = (files: Zippable): Map<string, number> => new Map(Object.entries(files).map(([name, content]) => [name, updateCrc32(0, content as Uint8Array)]));

describe('hasEndRecord', () => {
  it('projects R12 is true for the tail of a whole zip and for a tail that is only the 22-byte end record', () => {
    const zip = zipSync(FILES);
    expect(hasEndRecord(zip)).toBe(true);
    expect(hasEndRecord(zip.subarray(zip.length - 22))).toBe(true);
    expect(hasEndRecord(zipSync({}))).toBe(true);
  });

  it('projects R12 is false when the end is cut off, shorter than a record, or empty', () => {
    const zip = zipSync(FILES);
    expect(hasEndRecord(zip.subarray(0, zip.length - 1))).toBe(false);
    expect(hasEndRecord(zip.subarray(zip.length - 21))).toBe(false);
    expect(hasEndRecord(new Uint8Array(0))).toBe(false);
  });

  it('projects R12 is false when the record\'s signature is wrong or it carries a comment', () => {
    const zip = zipSync(FILES);
    const badSignature = zip.slice();
    badSignature[zip.length - 22] = 0x51;
    expect(hasEndRecord(badSignature)).toBe(false);
    const withComment = zip.slice();
    withComment[zip.length - 2] = 5; // the comment length field says a comment follows
    expect(hasEndRecord(withComment)).toBe(false);
  });
});

describe('findChecksumProblem', () => {
  it('projects R12 gives null when every entry\'s unpacked CRC-32 matches the zip\'s own record', () => {
    const zip = zipSync(FILES);
    expect(findChecksumProblem(checksumsOf(FILES), zip, zip.length)).toBeNull();
  });

  it('projects R12 an entry whose bytes no longer match its recorded checksum is reported as damaged by name', () => {
    const zip = zipSync(FILES);
    const unpacked = checksumsOf(FILES);
    unpacked.set('project.json', updateCrc32(0, bytes('{"id":"x"}')));
    expect(findChecksumProblem(unpacked, zip, zip.length)).toBe('"project.json" in the zip is damaged.');
  });

  it('projects R12 a zip cut off before its central directory is reported as cut off or incomplete', () => {
    const zip = zipSync(FILES);
    const cut = zip.subarray(0, zip.length - 30);
    expect(findChecksumProblem(checksumsOf(FILES), cut, cut.length)).toBe('The zip is cut off or incomplete.');
    expect(findChecksumProblem(new Map(), new Uint8Array(0), 0)).toBe('The zip is cut off or incomplete.');
  });

  it('projects R12 a zip that lists a different number of entries than were unpacked is reported as incomplete', () => {
    const zip = zipSync(FILES);
    const unpacked = checksumsOf(FILES);
    unpacked.delete('blobs/model.glb');
    expect(findChecksumProblem(unpacked, zip, zip.length)).toBe('The zip is cut off or incomplete.');
  });

  it('projects R12 an entry the zip lists but that was never unpacked (another name in its place) is reported by name', () => {
    const zip = zipSync(FILES);
    const unpacked = checksumsOf(FILES);
    unpacked.delete('blobs/model.glb');
    unpacked.set('blobs/other.glb', 7);
    expect(findChecksumProblem(unpacked, zip, zip.length)).toBe('The zip lists "blobs/model.glb" but does not contain it.');
  });

  it('projects R12 a long entry name is shortened in the reason', () => {
    const name = `blobs/${'n'.repeat(80)}`;
    const files: Zippable = { 'manifest.json': bytes('{}'), [name]: bytes('x') };
    const zip = zipSync(files);
    const unpacked = checksumsOf(files);
    unpacked.set(name, 1);
    expect(findChecksumProblem(unpacked, zip, zip.length)).toBe(`"${name.slice(0, 60)}..." in the zip is damaged.`);
  });

  it('projects R12 extra bytes after the end record (or a wrong source length) are not accepted as a whole zip', () => {
    const zip = zipSync(FILES);
    const padded = new Uint8Array(zip.length + 5);
    padded.set(zip);
    expect(findChecksumProblem(checksumsOf(FILES), padded, padded.length)).toBe('The zip is cut off or incomplete.');
    expect(findChecksumProblem(checksumsOf(FILES), zip, zip.length + 1)).toBe('The zip is cut off or incomplete.');
  });

  it('projects R12 only the last bytes are needed: the directory is found in a tail shorter than the zip', () => {
    const files: Zippable = { 'manifest.json': bytes('{}'), 'blobs/big.bin': new Uint8Array(5000).fill(8) };
    const zip = zipSync(files, { level: 0 });
    const tail = zip.subarray(zip.length - 400);
    expect(findChecksumProblem(checksumsOf(files), tail, zip.length)).toBeNull();
  });
});
