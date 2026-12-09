import { expect, test, type Page } from '@playwright/test';
import { openHarness, PASSWORD, RUN_TIMEOUT, snapshot, toolbar } from './appModeSupport';

// Custom generation (specs/generation/custom) in the real app on the real GPU, with the harness's fake provider.
const overlay = (page: Page) => page.getByRole('region', { name: 'Custom generation setup' });

async function openSetup(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Custom setup' }).click(); // custom R1: the gear beside Generate opens the setup
  await expect(overlay(page)).toBeVisible();
  await expect(overlay(page).getByRole('figure')).toHaveCount(6, { timeout: RUN_TIMEOUT }); // custom R3: the six snapshots, drawn on the GPU
}

test('custom R2 R3 R4 R7 the setup overlay shows six snapshots, opens on the Default preset and Confirm closes it', async ({ page }) => {
  test.setTimeout(240_000);
  await openHarness(page);
  await openSetup(page);
  for (const name of ['Image 1', 'Image 2', 'Image 3', 'Image 4', 'Auxiliary image']) await expect(overlay(page).getByRole('group', { name, exact: true })).toBeVisible();
  await expect(overlay(page).getByRole('group', { name: 'Image 5', exact: true })).toHaveCount(0);
  await expect(overlay(page).getByRole('checkbox', { name: 'Include auxiliary cameras' })).not.toBeChecked(); // custom R4: off until ticked
  await overlay(page).getByRole('button', { name: 'Confirm' }).click();
  await expect(overlay(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Generate (custom)' })).toBeEnabled();
});

test('custom R30 with the overlay open the top bar, the left panel and the rest of the Generate panel are inert, Additional settings still works, and Cancel frees everything', async ({ page }) => {
  test.setTimeout(240_000);
  await openHarness(page);
  await openSetup(page);
  for (const id of ['shell-top', 'shell-left']) await expect(page.getByTestId(id)).toHaveAttribute('inert', '');
  const prompt = page.getByRole('textbox', { name: 'Prompt' });
  await expect(prompt.locator('xpath=ancestor-or-self::*[@inert]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Additional settings' }).click();
  const borders = page.getByRole('checkbox', { name: 'Tile borders' });
  const before = await borders.isChecked();
  await page.getByText('Tile borders', { exact: true }).click(); // the checkbox itself is visually hidden behind its label
  await expect(borders).toBeChecked({ checked: !before, timeout: 15_000 });
  await expect(overlay(page).getByRole('figure')).toHaveCount(6, { timeout: RUN_TIMEOUT }); // R3: the snapshots are taken again
  await overlay(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(overlay(page)).toBeHidden();
  await expect(page.locator('[inert]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Generate', exact: true })).toBeVisible(); // Standard again: the Generate button, not "Generate (custom)"
});

test('custom R3 a snapshot dragged onto another image moves its camera there, and Cancel drops the edit', async ({ page }) => {
  test.setTimeout(240_000);
  await openHarness(page);
  await openSetup(page);
  await overlay(page).getByRole('group', { name: 'Snapshots' }).getByRole('button', { name: 'Top', exact: true }).dragTo(overlay(page).getByRole('group', { name: 'Image 1', exact: true }));
  await expect(overlay(page).getByRole('button', { name: 'Remove Top from image 1' })).toBeVisible();
  await expect(overlay(page).getByRole('button', { name: 'Remove Top from image 4' })).toHaveCount(0);
  await overlay(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(overlay(page)).toBeHidden();
  await page.getByRole('button', { name: 'Custom setup' }).click();
  await expect(overlay(page).getByRole('button', { name: 'Remove Top from image 1' })).toHaveCount(0); // the edit was dropped
});

test('custom R9 R13 R14 R16 a custom run asks the model once for the lead, then once for each other image, and opens the set', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await openSetup(page);
  await overlay(page).getByText('Include auxiliary cameras', { exact: true }).click(); // custom R4: off until ticked; ticked here for a fifth image
  await overlay(page).getByRole('button', { name: 'Confirm' }).click();
  await page.getByRole('textbox', { name: 'Prompt' }).fill('a mossy stone');
  await page.getByRole('button', { name: 'Generate (custom)' }).click();
  await page.getByRole('dialog', { name: 'Generate 5 images?' }).getByRole('button', { name: 'Generate' }).click(); // custom R8: more than 4 images ask first
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(toolbar(page)).toBeVisible({ timeout: RUN_TIMEOUT });
  const calls = (await snapshot(page)).providerCalls.filter((call) => call.kind === 'generate');
  expect(calls).toHaveLength(5);
  expect(calls[0]!.referenceCount).toBe(0); // the lead gets the user's references, here none
  expect(calls.slice(1).every((call) => call.referenceCount === 1)).toBe(true); // the others get only the lead's image
  await expect(page.getByRole('status').filter({ hasText: 'Reusing the enhanced prompt' })).toBeVisible(); // generate R41: the next Generate would reuse the answer
});
