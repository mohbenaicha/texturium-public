import { expect, test } from '@playwright/test';
import { generateSet, openHarness, RUN_TIMEOUT, toolbar, viewportCanvas } from './appModeSupport';

// Mode R32 in the real app on the real GPU: after Bake the viewport model shows the baked texture, and it stays after a reload of the page.
test('mode R32 Bake puts the baked texture on the viewport model, and it is still there when the project is opened again', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  const albedo = page.getByTestId('shell-left').getByRole('radio', { name: 'Albedo' });
  await albedo.check(); // the flat colour view: the picture, with no lighting
  const before = await viewportCanvas(page).screenshot();

  await generateSet(page, 'first stone');
  await page.getByRole('button', { name: 'Bake', exact: true }).click();
  await expect(toolbar(page)).toBeHidden({ timeout: RUN_TIMEOUT });
  await expect.poll(async () => (await viewportCanvas(page).screenshot()).equals(before), { timeout: RUN_TIMEOUT }).toBe(false);
  const baked = await viewportCanvas(page).screenshot();

  await page.reload();
  await page.waitForFunction(() => window.appStarted === true);
  await albedo.check();
  await expect.poll(async () => (await viewportCanvas(page).screenshot()).equals(before), { timeout: RUN_TIMEOUT }).toBe(false);
  expect((await viewportCanvas(page).screenshot()).equals(baked)).toBe(true);
});
