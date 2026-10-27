import { expect, test } from '@playwright/test';
import { enterSet, exitMode, generateSet, openHarness, RUN_TIMEOUT, snapshot, toolbar } from './appModeSupport';

// Mode R35 in the real app on the real GPU: delete a saved set from the Projections tab, after a confirmation.
test('mode R35 Delete set asks first, then removes the set with its files and bake, and the other set still enters', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await generateSet(page, 'first stone');
  await page.getByRole('button', { name: 'Bake', exact: true }).click();
  await expect(toolbar(page)).toBeHidden({ timeout: RUN_TIMEOUT });
  await generateSet(page, 'second stone', false);
  await exitMode(page);
  expect((await snapshot(page)).sets.map((set) => ({ prompt: set.prompt, baked: set.baked }))).toEqual(expect.arrayContaining([{ prompt: 'first stone', baked: true }, { prompt: 'second stone', baked: false }]));

  await page.getByRole('tab', { name: 'Projections' }).click();
  const rows = page.locator('.saved-sets__row');
  await expect(rows).toHaveCount(2);
  const first = rows.filter({ hasText: 'first stone' });

  await first.getByRole('button', { name: 'Delete set' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete this projection set?' });
  await expect(dialog).toContainText('first stone');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(rows).toHaveCount(2);
  expect((await snapshot(page)).sets).toHaveLength(2); // cancel deleted nothing

  await first.getByRole('button', { name: 'Delete set' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('second stone');
  expect((await snapshot(page)).sets.map((set) => set.prompt)).toEqual(['second stone']);
  expect(await page.evaluate(() => window.probe!.leftoverFiles())).toEqual([]); // the set's files and its bake are gone
  await expect(rows.first().getByRole('button', { name: 'Delete set' })).toBeFocused(); // the focus moved to the row now at that position

  await enterSet(page, 'second stone');
  await exitMode(page);
});
