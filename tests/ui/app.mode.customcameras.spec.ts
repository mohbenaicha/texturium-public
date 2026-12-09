import { expect, test, type Page } from '@playwright/test';
import { openHarness, PASSWORD, RUN_TIMEOUT, toolbar, viewportCanvas } from './appModeSupport';

// Custom cameras (specs/generation/custom-cameras) in the real app on the real GPU, with the harness's fake provider.
const overlay = (page: Page) => page.getByRole('region', { name: 'Custom generation setup' });
const placement = (page: Page) => page.getByRole('region', { name: 'Camera placement' });
const row = (page: Page) => overlay(page).getByRole('group', { name: 'Snapshots' });
const busy = (page: Page) => overlay(page).getByRole('status', { name: 'Taking snapshots' });

test('custom-cameras R14 R17 R18 R19 R21 R24 two placed cameras get their own pictures, run, and name the layers', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await page.getByRole('button', { name: 'Custom setup' }).click();
  await expect(overlay(page).getByRole('figure')).toHaveCount(6, { timeout: RUN_TIMEOUT });
  await overlay(page).getByRole('tab', { name: 'Custom' }).click();
  await expect(row(page).getByRole('figure')).toHaveCount(0);
  await expect(overlay(page).getByRole('button', { name: 'Confirm' })).toBeDisabled();

  await row(page).getByRole('button', { name: 'Add snapshot' }).click();
  await expect(placement(page)).toBeVisible();
  await expect(overlay(page)).toHaveCount(0);
  // R17: the guide's centre is the canvas's centre, its side 0.7 of the smaller one.
  const canvas = (await viewportCanvas(page).boundingBox())!;
  const guide = (await page.getByTestId('camera-guide').boundingBox())!;
  expect(Math.abs(guide.width - 0.7 * Math.min(canvas.width, canvas.height))).toBeLessThan(2);
  expect(Math.abs(guide.x + guide.width / 2 - (canvas.x + canvas.width / 2))).toBeLessThan(2);
  expect(Math.abs(guide.y + guide.height / 2 - (canvas.y + canvas.height / 2))).toBeLessThan(2);
  await page.keyboard.press('a'); // R28: A is Add; placement stays open
  await expect(placement(page).getByRole('list', { name: 'Snapshots taken' }).locator('.setup-thumb')).toHaveCount(1, { timeout: RUN_TIMEOUT });
  await placement(page).getByRole('button', { name: 'Confirm' }).click();
  await expect(row(page).getByRole('figure')).toHaveCount(1);

  await row(page).getByRole('button', { name: 'Add snapshot' }).click();
  await page.mouse.move(canvas.x + canvas.width / 2 - 150, canvas.y + canvas.height / 2);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width / 2 + 100, canvas.y + canvas.height / 2 - 60, { steps: 12 });
  await page.mouse.up();
  await placement(page).getByRole('button', { name: 'Add', exact: true }).click();
  await placement(page).getByRole('button', { name: 'Confirm' }).click();
  await expect(row(page).getByRole('figure')).toHaveCount(2);
  await expect(busy(page)).toHaveCount(0, { timeout: RUN_TIMEOUT });

  const image = overlay(page).getByRole('group', { name: 'Image 1', exact: true });
  for (const name of ['Camera 1', 'Camera 2']) await row(page).getByRole('button', { name, exact: true }).dragTo(image);
  await expect(overlay(page).getByRole('button', { name: 'Remove Camera 2 from image 1' })).toBeVisible();
  await overlay(page).getByRole('button', { name: 'Confirm' }).click();
  await expect(overlay(page)).toBeHidden();

  await page.getByRole('textbox', { name: 'Prompt' }).fill('a mossy stone');
  await page.getByRole('button', { name: 'Generate (custom)' }).click();
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(toolbar(page)).toBeVisible({ timeout: RUN_TIMEOUT });
  await expect(page.getByRole('button', { name: /^1 Camera 1$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^2 Camera 2$/ })).toBeVisible();
});
