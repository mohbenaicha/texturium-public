import { zipSync, type Zippable } from 'fflate';
import { describe, expect, it } from 'vitest';
import { readCentralDirectoryChecksums } from '../../../src/projects/zip/centralDirectory';
import { updateCrc32 } from '../../../src/projects/zip/crc32';

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

function zipOf(entries: Zippable): Uint8Array {
  return zipSync(entries, { level: 0 });
}

const view = (zip: Uint8Array): DataView => new DataView(zip.buffer, zip.byteOffset, zip.byteLength);

describe('readCentralDirectoryChecksums', () => {
  it('projects R12 lists every entry name with the CRC the zip records for it', () => {
    const zip = zipOf({ 'a.json': bytes('{"a":1}'), 'blobs/b.png': bytes('png bytes') });
    const result = readCentralDirectoryChecksums(zip, zip.length);
    expect(result).toEqual([
      { name: 'a.json', crc: updateCrc32(0, bytes('{"a":1}')) },
      { name: 'blobs/b.png', crc: updateCrc32(0, bytes('png bytes')) },
    ]);
  });

  it('projects R12 reads the same list from just the last bytes when the source is longer', () => {
    const zip = zipOf({ 'a.json': bytes('x'.repeat(5000)) });
    const tail = zip.slice(zip.length - 200);
    expect(readCentralDirectoryChecksums(tail, zip.length)).toEqual([{ name: 'a.json', crc: updateCrc32(0, bytes('x'.repeat(5000))) }]);
  });

  it('projects R12 a directory that does not end where the end record starts is unreadable', () => {
    const zip = zipOf({ 'a.json': bytes('x') });
    expect(readCentralDirectoryChecksums(zip, zip.length + 1)).toBeNull();
    const shifted = zip.slice();
    view(shifted).setUint32(shifted.length - 22 + 16, view(shifted).getUint32(shifted.length - 22 + 16, true) + 1, true);
    expect(readCentralDirectoryChecksums(shifted, shifted.length)).toBeNull();
  });

  it('projects R12 a directory larger than the bytes kept is unreadable', () => {
    const zip = zipOf({ 'a.json': bytes('x'), 'b.json': bytes('y') });
    expect(readCentralDirectoryChecksums(zip.slice(zip.length - 40), zip.length)).toBeNull();
  });

  it('projects R12 an entry count that differs from the headers found is unreadable', () => {
    const zip = zipOf({ 'a.json': bytes('x'), 'b.json': bytes('y') });
    const wrong = zip.slice();
    view(wrong).setUint16(wrong.length - 22 + 10, 3, true);
    expect(readCentralDirectoryChecksums(wrong, wrong.length)).toBeNull();
  });

  it('projects R12 a name listed twice is unreadable', () => {
    const zip = zipOf({ 'a.json': bytes('x'), 'b.json': bytes('y') });
    const doubled = zip.slice();
    const at = doubled.length - 22 - 46 - 'b.json'.length; // the second header's name
    doubled.set(bytes('a.json'), at + 46);
    expect(readCentralDirectoryChecksums(doubled, doubled.length)).toBeNull();
  });

  it('projects R12 bytes that are not a zip are unreadable', () => {
    expect(readCentralDirectoryChecksums(bytes('this is not a zip file at all, only some text'), 44)).toBeNull();
    expect(readCentralDirectoryChecksums(new Uint8Array(0), 0)).toBeNull();
  });
});
