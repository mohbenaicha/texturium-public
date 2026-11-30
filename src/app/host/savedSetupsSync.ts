import type { StoreApi } from 'zustand';
import { mergeSavedSetups, type GenerateState, type NamedPlanRecord } from '../../generation';
import type { ProjectStore } from '../../projects/ProjectStore';
import { runAfterEarlierWrites } from './generateSettingsSync';

// custom-cameras R5-R7: the saved setups are app-wide. They are read when a project opens and written when the panel's list changes.

/**
 * R6: moves the setups a project still holds into the app's list and returns the list to show. The project is emptied only after
 * the app settings are saved; when they are not (or the project is read-only) it keeps them, and the list still shows them.
 */
export function adoptProjectSetups(store: Pick<ProjectStore, 'loadProject' | 'saveProject' | 'loadAppSettings' | 'saveAppSettings'>, projectId: string, canWrite: boolean): Promise<NamedPlanRecord[]> {
  return runAfterEarlierWrites(projectId, async () => {
    const project = await store.loadProject(projectId);
    let held = project.ok ? project.value.generate.customSetups : [];
    if (project.ok && canWrite && held.length > 0) {
      const moved = held;
      const saved = await store.saveAppSettings((current) => ({ customSetups: mergeSavedSetups(current.customSetups, moved) }));
      if (saved.ok) {
        await store.saveProject({ ...project.value, generate: { ...project.value.generate, customSetups: [] } });
        held = [];
      }
    }
    return mergeSavedSetups((await store.loadAppSettings()).customSetups, held);
  });
}

// R7: only what the panel changed is applied, so a stored setup it does not list stays. An unchanged setup is the same object.
function applySetupChange(stored: readonly NamedPlanRecord[], before: readonly NamedPlanRecord[], after: readonly NamedPlanRecord[]): NamedPlanRecord[] {
  const listed = new Set(after.map((setup) => setup.name));
  const removed = new Set(before.filter((setup) => !listed.has(setup.name)).map((setup) => setup.name));
  const unchanged = new Set(before);
  const written = new Map(after.filter((setup) => !unchanged.has(setup)).map((setup) => [setup.name, setup]));
  const kept = stored.filter((setup) => !removed.has(setup.name)).map((setup) => written.get(setup.name) ?? setup);
  const held = new Set(stored.map((setup) => setup.name));
  return [...kept, ...[...written.values()].filter((setup) => !held.has(setup.name))];
}

/** R7: stores each change of the panel's list. Returns the stop function. */
export function watchSavedSetups(store: Pick<ProjectStore, 'saveAppSettings'>, panel: StoreApi<GenerateState>, onFull: () => void): () => void {
  return panel.subscribe((next, previous) => {
    if (next.customSetups === previous.customSetups) return;
    void store.saveAppSettings((current) => ({ customSetups: applySetupChange(current.customSetups, previous.customSetups, next.customSetups) })).then((saved) => {
      if (!saved.ok && (saved.error.code === 'quota-exceeded' || saved.error.code === 'storage-unavailable')) onFull();
    });
  });
}
