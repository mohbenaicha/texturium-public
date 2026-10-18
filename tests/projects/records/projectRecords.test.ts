import { describe, expect, it } from 'vitest';
import { isSafeBlobKey, MAX_PROJECT_NAME_LENGTH, normalizeProjectName, summarizeProject } from '../../../src/projects/records/projectRecords';
import { omit, sampleProjectRecord } from '../projectFixtures';

describe('project names', () => {
  it('R3 a name is trimmed and kept as typed otherwise', () => {
    expect(normalizeProjectName('  Skarrik helmet  ')).toBe('Skarrik helmet');
    expect(normalizeProjectName('Ünïcode 头盔 #2')).toBe('Ünïcode 头盔 #2');
  });

  it('R3 an empty or blank name is refused', () => {
    expect(normalizeProjectName('')).toBeNull();
    expect(normalizeProjectName('   \t ')).toBeNull();
  });

  it('R3 120 characters is the longest name; one more is refused', () => {
    expect(MAX_PROJECT_NAME_LENGTH).toBe(120);
    expect(normalizeProjectName('a'.repeat(120))).toBe('a'.repeat(120));
    expect(normalizeProjectName('a'.repeat(121))).toBeNull();
    expect(normalizeProjectName(` ${'a'.repeat(120)} `)).toBe('a'.repeat(120)); // the limit counts the trimmed name
  });
});

describe('project summary', () => {
  it('R7 the list entry carries the name, change time, thumbnail key and triangle count, and nothing heavy', () => {
    expect(summarizeProject(sampleProjectRecord())).toEqual({
      id: '3f0b2f6e-8c2a-4a57-9a43-0d6f3b1f7a11',
      name: 'Skarrik helmet',
      updatedAt: '2026-10-18T10:15:00.000Z',
      thumbnailKey: 'thumbnail.jpg',
      triangleCount: 20812,
    });
  });

  it('R7 a project with no thumbnail has no thumbnail key in its summary', () => {
    expect(summarizeProject(omit(sampleProjectRecord(), 'thumbnailKey'))).not.toHaveProperty('thumbnailKey');
  });
});

describe('blob keys', () => {
  it('R3 relative paths inside the project folder are safe', () => {
    for (const key of ['model.glb', 'textures/Body-albedo.png', 'sets/set-1/returned.png', 'refs/ref-1.png', 'thumbnail.jpg']) {
      expect(isSafeBlobKey(key), key).toBe(true);
    }
  });

  it('R3 paths that could leave the project folder or are not plain relative paths are refused', () => {
    for (const key of ['', '../model.glb', 'a/../b', '/etc/passwd', 'C:/Windows/x', 'C:\\x', 'a\\b', './a', 'a//b', 'a/', 'a\0b']) {
      expect(isSafeBlobKey(key), JSON.stringify(key)).toBe(false);
    }
  });
});
