import { describe, expect, it } from 'vitest';
import { describeStorageShortage, formatBytes } from '../../../src/projects/storage/storageText';

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

describe('formatBytes', () => {
  it('projects R2 shows whole sizes without a decimal', () => {
    expect(formatBytes(120 * MIB)).toBe('120 MB');
    expect(formatBytes(1024)).toBe('1 KB');
  });

  it('projects R2 shows fractional sizes with one decimal', () => {
    expect(formatBytes(1.5 * GIB)).toBe('1.5 GB');
    expect(formatBytes(1536)).toBe('1.5 KB');
  });

  it('projects R2 moves to the next unit at 1024 of the one below', () => {
    expect(formatBytes(1023 * 1024)).toBe('1023 KB');
    expect(formatBytes(1024 * 1024)).toBe('1 MB');
    expect(formatBytes(1024 * GIB)).toBe('1 TB');
  });

  it('projects R2 never prints 1024 of a unit: a value that rounds up to it goes to the next unit', () => {
    expect(formatBytes(1024 * 1024 - 1)).toBe('1 MB');
    expect(formatBytes(1024 * MIB - 1)).toBe('1 GB');
  });

  it('projects R2 starts at KB, so zero bytes read 0 KB and a negative size is treated as zero', () => {
    expect(formatBytes(0)).toBe('0 KB');
    expect(formatBytes(-500)).toBe('0 KB');
  });

  it('projects R2 stays in TB for sizes beyond it', () => {
    expect(formatBytes(2048 * 1024 * GIB)).toBe('2048 TB');
  });
});

describe('describeStorageShortage', () => {
  it('projects R2 says storage is full when the browser refused a write', () => {
    expect(describeStorageShortage({ usedBytes: 10 * MIB, quotaBytes: 100 * MIB }, true)).toBe('Browser storage is full, so changes cannot be saved.');
  });

  it('projects R2 says storage is full when there is no estimate', () => {
    expect(describeStorageShortage(null, false)).toBe('Browser storage is full, so changes cannot be saved.');
  });

  it('projects R2 reports the free space and the quota when storage is almost full', () => {
    expect(describeStorageShortage({ usedBytes: 900 * MIB, quotaBytes: GIB }, false)).toBe('Browser storage is almost full: 124 MB free of 1 GB.');
  });
});
