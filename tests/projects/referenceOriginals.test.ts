import { describe, expect, it } from 'vitest';
import { readProjectRecord } from '../../src/projects/records/readProjectRecord';
import { referenceBlobKey, referenceOriginalBlobKey } from '../../src/projects/records/blobKeys';
import { isSafeBlobKey } from '../../src/projects/records/projectRecords';
import { referencedBlobKeys } from '../../src/projects/zip/referencedBlobKeys';
import { reidentifyImport } from '../../src/projects/zip/reidentifyImport';
import { sampleProjectRecord } from './projectFixtures';

const withReference = (extra: Record<string, unknown>) => {
  const record = sampleProjectRecord();
  return { ...record, generate: { ...record.generate, referenceImages: [{ id: 'r1', blobKey: referenceBlobKey('r1'), name: 'a.png', width: 4, height: 4, ...extra }] } };
};
const edited = { originalBlobKey: referenceOriginalBlobKey('r1'), originalWidth: 8, originalHeight: 6 };

describe('reference originals in the project (reference-editor R17)', () => {
  it('R17 the original key is a safe path in its own folder and never equals a picture key', () => {
    for (const id of ['r1', 'a/b', 'x.original', '../x']) {
      expect(isSafeBlobKey(referenceOriginalBlobKey(id))).toBe(true);
      expect(referenceOriginalBlobKey(id)).not.toBe(referenceBlobKey(id));
      expect(referenceOriginalBlobKey(id).startsWith('references/')).toBe(false);
    }
    expect(referenceOriginalBlobKey('a')).not.toBe(referenceOriginalBlobKey('b'));
  });

  it('R17 a record with originals reads back all three fields', () => {
    const read = { ok: true as const, value: readProjectRecord(JSON.parse(JSON.stringify(withReference(edited)))) };
    expect(read.ok && read.value.generate.referenceImages[0]).toMatchObject(edited);
  });

  it('R17 a record saved before the feature reads as pristine', () => {
    const read = { ok: true as const, value: readProjectRecord(JSON.parse(JSON.stringify(withReference({})))) };
    expect(read.ok && read.value.generate.referenceImages[0]!.originalBlobKey).toBeUndefined();
  });

  it('R17 an unsafe original key, or an original without its size, is refused', () => {
    expect(() => readProjectRecord(JSON.parse(JSON.stringify(withReference({ ...edited, originalBlobKey: '../x' }))))).toThrow();
    expect(() => readProjectRecord(JSON.parse(JSON.stringify(withReference({ originalBlobKey: referenceOriginalBlobKey('r1') }))))).toThrow();
  });

  it('R17 the zip export lists the original file with the picture', () => {
    const read = { ok: true as const, value: readProjectRecord(JSON.parse(JSON.stringify(withReference(edited)))) };
    if (!read.ok) throw new Error('unreadable');
    const keys = referencedBlobKeys(read.value, []);
    expect(keys).toContain(referenceBlobKey('r1'));
    expect(keys).toContain(referenceOriginalBlobKey('r1'));
  });

  it('R17 the import keeps the original key pointing at its file', () => {
    const read = { ok: true as const, value: readProjectRecord(JSON.parse(JSON.stringify(withReference(edited)))) };
    if (!read.ok) throw new Error('unreadable');
    const out = reidentifyImport({ project: read.value, sets: [], tiles: [] }, { projectId: 'new', setIds: new Map() });
    expect(out.parts.project.generate.referenceImages[0]!.originalBlobKey).toBe(out.mapKey(referenceOriginalBlobKey('r1')));
  });
});
