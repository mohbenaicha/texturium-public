import type { StoreContext } from '../../../src/projects/operations/storeContext';
import { createProjectOperations } from '../../../src/projects/operations/projectOperations';
import { createTestStore, sampleNewProject, type TestStore } from '../store/storeFixtures';

export interface OperationsTest extends TestStore {
  /** The context the operations modules work with: the test store's database and files, ids `op-1`, `op-2`, ... and a clock moved by `advance`. */
  context: StoreContext;
}

export async function createOperationsTest(): Promise<OperationsTest> {
  const test = await createTestStore();
  let counter = 0;
  let time = Date.parse('2026-10-18T10:00:00.000Z');
  const context: StoreContext = { database: test.database, blobs: test.blobs, newId: () => `op-${++counter}`, now: () => new Date(time) };
  return {
    ...test,
    context,
    advance: (seconds) => void (time += seconds * 1000),
  };
}

/** The test with one project created through the project operations; its id is `op-1`. */
export async function createOperationsTestWithProject(): Promise<OperationsTest & { projectId: string }> {
  const test = await createOperationsTest();
  const created = await createProjectOperations(test.context).createProject(sampleNewProject());
  if (!created.ok) throw new Error('create failed');
  return { ...test, projectId: created.value.id };
}
