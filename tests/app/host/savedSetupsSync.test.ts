import { describe, expect, it, vi } from 'vitest';
import { adoptProjectSetups, watchSavedSetups } from '../../../src/app/host/savedSetupsSync';
import { createGenerateStore } from '../../../src/generation';
import type { NamedPlanStoredRecord } from '../../../src/projects/records/customPlanRecords';
import { storeFailure } from '../../../src/projects/storeError';
import { createTestStore, refuseNextCommit, sampleNewProject, type TestStore } from '../../projects/store/storeFixtures';

const settings = { provider: 'openai' as const, modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K' as const, quality: 'low' };
const setup = (name: string, camera = 0): NamedPlanStoredRecord => ({ name, plan: { sheets: [{ cameras: [camera], settings }], aux: null } });

async function projectHolding(test: TestStore, setups: NamedPlanStoredRecord[]): Promise<string> {
  const created = await test.store.createProject(sampleNewProject({ generate: { ...sampleNewProject().generate, customSetups: setups } }));
  if (!created.ok) throw new Error(created.error.message);
  return created.value.id;
}
const heldBy = async (test: TestStore, projectId: string): Promise<NamedPlanStoredRecord[]> => {
  const loaded = await test.store.loadProject(projectId);
  if (!loaded.ok) throw new Error(loaded.error.message);
  return loaded.value.generate.customSetups;
};
const appList = async (test: TestStore) => (await test.store.loadAppSettings()).customSetups;

describe('adoptProjectSetups (custom-cameras R5, R6)', () => {
  it('custom-cameras R6 the setups a project holds join the app list and the project is emptied', async () => {
    const test = await createTestStore();
    await test.store.saveAppSettings({ customSetups: [setup('a')] });
    const id = await projectHolding(test, [setup('a', 1), setup('b')]);
    const shown = await adoptProjectSetups(test.store, id, true);
    expect(shown).toEqual([setup('a'), setup('a (2)', 1), setup('b')]);
    expect(await appList(test)).toEqual(shown);
    expect(await heldBy(test, id)).toEqual([]);
  });

  it('custom-cameras R6 running it again adds nothing', async () => {
    const test = await createTestStore();
    const id = await projectHolding(test, [setup('a')]);
    await adoptProjectSetups(test.store, id, true);
    expect(await adoptProjectSetups(test.store, id, true)).toEqual([setup('a')]);
    expect(await appList(test)).toEqual([setup('a')]);
  });

  it('custom-cameras R5 opening one project and then another leaves the list as it is', async () => {
    const test = await createTestStore();
    const first = await projectHolding(test, [setup('a')]);
    const second = await projectHolding(test, []);
    const afterFirst = await adoptProjectSetups(test.store, first, true);
    expect(await adoptProjectSetups(test.store, second, true)).toEqual(afterFirst);
    expect(await appList(test)).toEqual([setup('a')]);
  });

  it('custom-cameras R6 a failed save leaves the project as it was, and the list still shows its setups', async () => {
    const test = await createTestStore();
    const id = await projectHolding(test, [setup('a')]);
    refuseNextCommit(test.database);
    expect(await adoptProjectSetups(test.store, id, true)).toEqual([setup('a')]);
    expect(await heldBy(test, id)).toEqual([setup('a')]);
    expect(await appList(test)).toEqual([]);
  });

  it('custom-cameras R6 a read-only project is shown merged and nothing is written', async () => {
    const test = await createTestStore();
    await test.store.saveAppSettings({ customSetups: [setup('b')] });
    const id = await projectHolding(test, [setup('a')]);
    expect(await adoptProjectSetups(test.store, id, false)).toEqual([setup('b'), setup('a')]);
    expect(await heldBy(test, id)).toEqual([setup('a')]);
    expect(await appList(test)).toEqual([setup('b')]);
  });

  it('custom-cameras R5 a project that cannot be read still gets the app list', async () => {
    const test = await createTestStore();
    await test.store.saveAppSettings({ customSetups: [setup('b')] });
    expect(await adoptProjectSetups(test.store, 'no-such-project', true)).toEqual([setup('b')]);
  });
});

describe('watchSavedSetups (custom-cameras R7)', () => {
  it('custom-cameras R7 saving, replacing and deleting a setup stores what the panel lists, until it is stopped', async () => {
    const test = await createTestStore();
    const panel = createGenerateStore();
    const stop = watchSavedSetups(test.store, panel, vi.fn());
    const stored = () => vi.waitFor(async () => expect(await appList(test)).toEqual(panel.getState().customSetups));
    panel.getState().saveCustomSetup('a', setup('a').plan);
    panel.getState().saveCustomSetup('b', setup('b', 1).plan);
    await stored();
    panel.getState().saveCustomSetup('a', setup('a', 2).plan);
    await stored();
    panel.getState().deleteCustomSetup('b');
    await stored();
    expect(await appList(test)).toEqual([setup('a', 2)]);
    stop();
    panel.getState().deleteCustomSetup('a');
    expect(await appList(test)).toEqual([setup('a', 2)]);
  });

  it('custom-cameras R7 a stored setup the panel does not list is kept by a save, a replace and a delete', async () => {
    const test = await createTestStore();
    await test.store.saveAppSettings({ customSetups: [setup('kept'), setup('a')] });
    const panel = createGenerateStore(); // as after a failed read at open: it lists nothing
    watchSavedSetups(test.store, panel, vi.fn());
    const stored = (expected: NamedPlanStoredRecord[]) => vi.waitFor(async () => expect(await appList(test)).toEqual(expected));
    panel.getState().saveCustomSetup('b', setup('b').plan);
    await stored([setup('kept'), setup('a'), setup('b')]);
    panel.getState().saveCustomSetup('a', setup('a', 2).plan); // new to this panel, held by the app: replaced in place
    await stored([setup('kept'), setup('a', 2), setup('b')]);
    panel.getState().deleteCustomSetup('b');
    await stored([setup('kept'), setup('a', 2)]);
  });

  it('custom-cameras R7 a setup the panel did not change is not written over what is stored', async () => {
    const test = await createTestStore();
    const panel = createGenerateStore();
    panel.getState().saveCustomSetup('a', setup('a').plan); // listed before the watch, as after a restore
    await test.store.saveAppSettings({ customSetups: [setup('a', 3)] }); // another tab has replaced it since
    watchSavedSetups(test.store, panel, vi.fn());
    panel.getState().saveCustomSetup('b', setup('b').plan);
    await vi.waitFor(async () => expect(await appList(test)).toEqual([setup('a', 3), setup('b')]));
  });

  it('custom-cameras R7 another change of the panel writes nothing', () => {
    const saveAppSettings = vi.fn(async () => ({ ok: true as const, value: undefined }));
    const panel = createGenerateStore();
    watchSavedSetups({ saveAppSettings }, panel, vi.fn());
    panel.getState().setPrompt('x');
    expect(saveAppSettings).not.toHaveBeenCalled();
  });

  it('custom-cameras R7 a full disk is reported', async () => {
    const onFull = vi.fn();
    const panel = createGenerateStore();
    watchSavedSetups({ saveAppSettings: async () => storeFailure('quota-exceeded', 'full') }, panel, onFull);
    panel.getState().saveCustomSetup('a', setup('a').plan);
    await vi.waitFor(() => expect(onFull).toHaveBeenCalledTimes(1));
  });
});
