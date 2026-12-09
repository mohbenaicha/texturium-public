// P4-S0: what the store keeps, recorded on the code before the storage refactor. A difference here is a change of stored format.
import { beforeAll, describe, expect, it } from 'vitest';
import { projectStoreNames } from '../../../src/appId';
import { createTestStore, type TestStore } from './storeFixtures';
import { dumpFiles, readGolden, runStoredFormatScript, toPlain, type ScriptRecord } from './storedFormatScript';

const request = <T>(pending: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    pending.onsuccess = () => resolve(pending.result);
    pending.onerror = () => reject(pending.error);
  });

/** Every record of every object store, with its key, read from IndexedDB itself, so a record left behind shows too. */
async function dumpRecords(test: TestStore): Promise<Record<string, unknown>> {
  const db = await request(test.factory.open(projectStoreNames(undefined).database));
  const dump: Record<string, unknown> = {};
  for (const name of Array.from(db.objectStoreNames).sort()) {
    // one transaction per request: nothing may be awaited between a transaction's requests but its own
    const keys = await request(db.transaction(name).objectStore(name).getAllKeys());
    const values = await request(db.transaction(name).objectStore(name).getAll());
    dump[name] = await toPlain(values.map((value, index) => ({ key: keys[index], value })));
  }
  db.close();
  return dump;
}

describe('the stored format after every write method', () => {
  let test: TestStore;
  let script: ScriptRecord;

  beforeAll(async () => {
    test = await createTestStore();
    script = await runStoredFormatScript(test);
  });

  it('R3 every project, set, brush tile, thumbnail and settings record is stored as recorded, optional fields absent where they were', async () => {
    expect(await dumpRecords(test)).toEqual(readGolden('storedRecords.json'));
  });

  it('R3 every file is stored under the recorded key with the recorded bytes, and a deleted project keeps none', async () => {
    expect(await dumpFiles(test.blobs, script.projectIds)).toEqual(readGolden('storedFiles.json'));
  });
});
