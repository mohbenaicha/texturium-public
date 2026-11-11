import { describe, expect, expectTypeOf, it } from 'vitest';
import type { ProjectStore } from '../../src/projects/ProjectStore';
import type { SharedProjectStore } from '../../src/projects/SharedProjectStore';
import type { ListViewStore } from '../../src/projects/ui/useProjectList';
import type { SettingsStore } from '../../src/shell/settings/SettingsView';
import type { StartupStore } from '../../src/shell/routing/startup';
import type { AppSettingsRecord } from '../../src/projects/records/appSettingsRecord';
import type { StoreResult } from '../../src/projects/storeError';

// An app with its own record type and a settings record that adds a field.
interface OtherRecord { id: string; tilesWide: number }
interface OtherSettings extends AppSettingsRecord { previewPrefs: { mesh: string } }
interface OtherStore extends SharedProjectStore {
  loadProject(id: string): Promise<StoreResult<OtherRecord>>;
  loadAppSettings(): Promise<OtherSettings>;
  saveAppSettings(patch: Partial<OtherSettings>): Promise<StoreResult<void>>;
}

describe('SharedProjectStore', () => {
  it('shared/materialgen-prep R59 the projection store is a shared store', () => {
    expectTypeOf<ProjectStore>().toMatchTypeOf<SharedProjectStore>();
    expect(true).toBe(true);
  });

  it('shared/materialgen-prep R59 a store with another record type satisfies what the shell and the list need', () => {
    expectTypeOf<OtherStore>().toMatchTypeOf<ListViewStore>();
    expectTypeOf<OtherStore>().toMatchTypeOf<SettingsStore>();
    expectTypeOf<OtherStore>().toMatchTypeOf<StartupStore>();
    expect(true).toBe(true);
  });
});
