// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEMO_PROJECT_KEY, findDemoProjectId, seedDemoProject, type DemoImport } from '../../../src/app/tutorial/demoProject';

const bundle = [{ name: 'Tutorial ball', open: async () => new ReadableStream<Uint8Array>() }];
const imported: DemoImport = async () => ({ ok: true, value: { id: 'p-demo', name: 'Tutorial ball' } });
const lister = (...projects: Array<{ id: string; name: string }>) => ({ listProjects: async () => ({ ok: true as const, value: projects }) });

afterEach(() => window.localStorage.clear());

describe('app/tutorial demo project (R2)', () => {
  it('TestR2_it_is_imported_once_and_its_id_stored', async () => {
    const importZip = vi.fn(imported);
    await seedDemoProject(importZip, bundle);
    await seedDemoProject(importZip, bundle);
    expect(importZip).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(DEMO_PROJECT_KEY)).toBe('p-demo');
  });

  it('TestR2_a_failed_import_is_reported_and_not_repeated', async () => {
    const importZip = vi.fn<DemoImport>(async () => ({ ok: false, error: { message: 'full' } }));
    expect(await seedDemoProject(importZip, bundle)).toEqual(['Tutorial ball: full']);
    expect(await seedDemoProject(importZip, bundle)).toEqual([]);
    expect(importZip).toHaveBeenCalledTimes(1);
  });

  it('TestR2_it_is_found_by_its_stored_id_never_by_name', async () => {
    const users = { id: 'mine', name: 'Tutorial ball' };
    expect(await findDemoProjectId(lister(users), () => false)).toBeNull();
    await seedDemoProject(imported, bundle);
    expect(await findDemoProjectId(lister(users, { id: 'p-demo', name: 'Renamed' }), () => false)).toBe('p-demo');
    expect(await findDemoProjectId(lister(users), () => false)).toBeNull(); // deleted
  });

  it('TestR2_a_tour_started_during_the_import_waits_for_it', async () => {
    let pending = true;
    setTimeout(() => {
      window.localStorage.setItem(DEMO_PROJECT_KEY, 'p-demo');
      pending = false;
    }, 15);
    expect(await findDemoProjectId(lister({ id: 'p-demo', name: 'x' }), () => pending, 5)).toBe('p-demo');
  });
});
