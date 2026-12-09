import type { StoreError } from '../../projects/storeError';
import { seedSampleProjects, type SampleSource } from '../../shell';

/** app/tutorial R2: local storage holds the demo project's id; '' once seeding has started and no id is known. */
export const DEMO_PROJECT_KEY = 'texturium.tutorial.demo';

// The demo zip that ships with the app build; none until the file is in the folder.
const URLS = import.meta.glob('../data/demo-project/*.zip', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

export const BUNDLED_DEMO: readonly SampleSource[] = Object.values(URLS).map((url) => ({
  name: 'Tutorial ball',
  open: async () => {
    const response = await fetch(url);
    if (!response.ok || response.body === null) throw new Error(`The file could not be loaded (${response.status}).`);
    return response.body;
  },
}));

export type DemoImport = (zip: ReadableStream<Uint8Array>) => Promise<{ ok: true; value: { id: string; name: string } } | { ok: false; error: Pick<StoreError, 'message'> }>;

const readStored = (): string | null => {
  try {
    return window.localStorage.getItem(DEMO_PROJECT_KEY);
  } catch {
    return null;
  }
};

/** Imports the demo once on this device and keeps its id; the lines of what went wrong. The flag is saved before the import, so it is never repeated. */
export async function seedDemoProject(importZip: DemoImport, samples: readonly SampleSource[] = BUNDLED_DEMO): Promise<string[]> {
  if (samples.length === 0) return [];
  const outcome = await seedSampleProjects({
    samples,
    isSeeded: async () => readStored() !== null,
    markSeeded: async () => {
      try {
        window.localStorage.setItem(DEMO_PROJECT_KEY, '');
        return { ok: true, value: undefined };
      } catch {
        return { ok: false, error: { code: 'storage-unavailable', message: 'The browser is blocking site data.' } };
      }
    },
    importZip: async (zip) => {
      const imported = await importZip(zip);
      if (!imported.ok) return { ok: false, error: { code: 'corrupt', message: imported.error.message } };
      window.localStorage.setItem(DEMO_PROJECT_KEY, imported.value.id);
      return imported;
    },
  });
  return outcome.failures;
}

interface ProjectLister {
  listProjects(): Promise<{ ok: true; value: ReadonlyArray<{ id: string }> } | { ok: false }>;
}

/** The demo's id when that project is still there, found by id and never by name; waits while the import runs. */
export async function findDemoProjectId(store: ProjectLister, isPending: () => boolean, pollMs: number = 100): Promise<string | null> {
  while (isPending()) await new Promise((resolve) => setTimeout(resolve, pollMs));
  const id = readStored();
  if (id === null || id === '') return null;
  const listed = await store.listProjects();
  return listed.ok && listed.value.some((project) => project.id === id) ? id : null;
}
