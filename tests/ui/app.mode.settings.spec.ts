import { expect, test, type Page } from '@playwright/test';
import { exitMode, generateSet, openHarness, paintStroke, PASSWORD, RUN_TIMEOUT, snapshot, toolbar } from './appModeSupport';

const REFUSED = 'Gemini refused this key. Check it and replace it.';

async function chooseEnhancer(page: Page, label: string): Promise<void> {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('link', { name: 'Models' }).click();
  const dropdown = page.getByRole('combobox', { name: 'Prompt enhancer model' });
  await expect(dropdown).toBeEnabled();
  await dropdown.click();
  await page.getByRole('option', { name: label }).click();
  await expect(dropdown).toContainText(label);
}

test('settings R5 R7 api-keys R8 generate R8 the enhancer chosen under Settings is the one a run uses, and choosing another replaces it', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await chooseEnhancer(page, 'Gemini · Gemini 3.5 Flash Lite');
  await page.getByRole('button', { name: 'Back' }).click();
  await generateSet(page, 'first run');
  expect((await snapshot(page)).providerCalls.find((call) => call.kind === 'enhance')?.model).toBe('gemini-3.5-flash-lite');
  await exitMode(page);

  await chooseEnhancer(page, 'Gemini · Gemini 3.8 Flash');
  await page.getByRole('button', { name: 'Back' }).click();
  await generateSet(page, 'second run', false);
  const enhanceModels = (await snapshot(page)).providerCalls.filter((call) => call.kind === 'enhance').map((call) => call.model);
  expect(enhanceModels[0]).toBe('gemini-3.5-flash-lite');
  expect(enhanceModels[1]).toBe('gemini-3.8-flash');

  await page.reload();
  await page.waitForFunction(() => window.appStarted === true);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('link', { name: 'Models' }).click();
  await expect(page.getByRole('combobox', { name: 'Prompt enhancer model' })).toContainText('Gemini 3.8 Flash'); // the choice is stored, not only shown
});

test('settings R6 Refresh asks for the password, stores the lists and shows the time', async ({ page }) => {
  await openHarness(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('link', { name: 'Models' }).click();
  await expect(page.getByText('Showing the built-in list')).toBeVisible();
  await page.getByRole('button', { name: 'Refresh' }).click();
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByText(/^Updated /)).toBeVisible();
  await page.reload();
  await page.waitForFunction(() => window.appStarted === true); // the address still names the Models section
  await expect(page.getByText(/^Updated /)).toBeVisible(); // the cache survives a reload
});

test('settings R1 Settings from an open projection set saves the set and leaves the mode', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await generateSet(page, 'settings from a set');
  await paintStroke(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByTestId('settings-view')).toBeVisible({ timeout: RUN_TIMEOUT });
  const saved = await snapshot(page);
  expect(saved.sets[0]).toMatchObject({ prompt: 'settings from a set', status: 'ready' });
  expect(saved.sets[0]!.brushTiles).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(toolbar(page)).toBeHidden();
});

test('settings R4 api-keys R11 a key the provider refuses is flagged on its row and kept, the flag stays across sections, and a reload shows none', async ({ page }) => {
  await openHarness(page, '?fault=key-rejected');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const row = page.getByRole('group', { name: 'Gemini' });
  await row.getByRole('button', { name: 'Replace' }).click();
  await row.getByLabel('Gemini key').fill('a-replacement-key-1234');
  await row.getByRole('button', { name: 'Save' }).click();
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByText(REFUSED)).toBeVisible();
  await expect(row.getByRole('button', { name: 'Replace' })).toBeVisible(); // kept

  await page.getByRole('link', { name: 'Models' }).click();
  await page.getByRole('link', { name: 'API keys' }).click();
  await expect(page.getByText(REFUSED)).toBeVisible();

  await page.reload();
  await page.waitForFunction(() => window.appStarted === true); // the address still names the API keys section
  await expect(page.getByRole('group', { name: 'Gemini' }).getByRole('button', { name: 'Replace' })).toBeVisible();
  await expect(page.getByText(REFUSED)).toHaveCount(0);
});
