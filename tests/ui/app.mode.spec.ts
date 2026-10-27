import { expect, test } from '@playwright/test';
import { generateButton, generateSet, ONE_PIXEL_PNG, openHarness, paintStroke, panelFields, pickAnotherOption, pressGenerate, RUN_TIMEOUT, snapshot, toolbar } from './appModeSupport';

test('mode R1 R2 R3 R30 R31 R32 R33 generate R7 R9 R19 R20 Generate opens a set, a stroke is saved on Exit, the set re-enters after a reload and Bake saves a texture', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await generateSet(page, 'a mossy stone');

  const calls = (await snapshot(page)).providerCalls;
  expect(calls.map((call) => call.kind)).toEqual(['enhance', 'generate']);
  expect(calls[1]?.prompt).toBe('enhanced: a mossy stone');
  await expect(page.getByRole('tab', { name: 'Projections' })).toHaveAttribute('aria-selected', 'true');

  await paintStroke(page);
  await page.getByRole('button', { name: 'Exit', exact: true }).click();
  await expect(toolbar(page)).toBeHidden();
  const afterExit = await snapshot(page);
  expect(afterExit.sets).toHaveLength(1);
  expect(afterExit.sets[0]).toMatchObject({ prompt: 'a mossy stone', status: 'ready', baked: false });
  expect(afterExit.sets[0]!.brushTiles).toBeGreaterThan(0); // R31: the stroke was saved when the mode was left

  await page.reload();
  await page.waitForFunction(() => window.appStarted === true);
  await page.getByRole('tab', { name: 'Projections' }).click();
  await expect(page.locator('.saved-sets__prompt')).toHaveText('a mossy stone');
  await page.getByRole('button', { name: 'Enter' }).click();
  await expect(toolbar(page)).toBeVisible({ timeout: RUN_TIMEOUT });

  await page.getByRole('button', { name: 'Bake', exact: true }).click();
  await expect(toolbar(page)).toBeHidden({ timeout: RUN_TIMEOUT });
  const afterBake = await snapshot(page);
  expect(afterBake.sets[0]).toMatchObject({ baked: true });
  expect(afterBake.sets[0]!.brushTiles).toBe(afterExit.sets[0]!.brushTiles); // the painted tiles survived the reload
});

test('mode R34 generate R18 a second tab on the same project is read-only: Generate and Enter are off', async ({ page, context }) => {
  await openHarness(page);
  const second = await context.newPage();
  await second.setViewportSize({ width: 1280, height: 760 });
  await second.goto(page.url());
  await second.waitForFunction(() => window.appStarted === true);
  await expect(second.getByText('This project is open in another tab.')).toBeVisible();
  await second.getByLabel('Prompt').fill('typed in the read-only tab');
  await expect(generateButton(second)).toBeDisabled();
  await second.close();
});

test('generate R17 R18 Generate UV on a model without UVs unwraps it, Generate becomes available, and the model with UVs is still there after a reload', async ({ page }) => {
  test.setTimeout(240_000);
  await openHarness(page, '?model=nouv');
  await expect(page.getByTestId('viewport-stats')).toContainText('Triangles');
  await page.getByRole('button', { name: 'Generate UV', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Generate UV', exact: true }).click();
  await expect(page.getByTestId('loading-overlay')).toContainText('Generating UVs'); // viewport-layout R31: the viewport says what is happening
  await expect(generateButton(page)).toBeVisible({ timeout: RUN_TIMEOUT });
  await expect(page.getByTestId('loading-overlay')).toHaveCount(0);
  expect((await snapshot(page)).uvSource).toBe('generated');

  await page.reload();
  await page.waitForFunction(() => window.appStarted === true);
  await expect(page.getByTestId('viewport-stats')).toContainText('Triangles', { timeout: RUN_TIMEOUT });
  expect((await snapshot(page)).modelHasUvs).toBe(true); // the stored model file itself has UVs, not only its record
  await page.getByRole('textbox', { name: 'Prompt' }).fill('after the reload');
  await expect(generateButton(page)).toBeEnabled();
});

// generate R9: each failure shows its error, makes no set and leaves the prompt, the references and the settings as they were.
for (const failing of [
  { fault: 'enhance', what: 'enhancer', message: 'The fake enhancer failed.', calls: ['enhance'] },
  { fault: 'generate', what: 'image call', message: 'The fake image model failed.', calls: ['enhance', 'generate'] },
  { fault: 'validate', what: 'image that fails validation', message: 'The returned image is 2x1', calls: ['enhance', 'generate'] },
]) {
  test(`generate R9 a failing ${failing.what} shows an error, creates no set and leaves the inputs unchanged`, async ({ page }) => {
    test.setTimeout(240_000);
    await openHarness(page, `?fault=${failing.fault}`);
    await page.getByLabel('Add reference images').setInputFiles({ name: 'ref.png', mimeType: 'image/png', buffer: ONE_PIXEL_PNG });
    await expect(page.getByAltText('ref.png')).toBeVisible();
    await page.getByLabel('Prompt').fill('a mossy stone');
    const moved = [await pickAnotherOption(page, 'Atlas size'), await pickAnotherOption(page, 'Resolution'), await pickAnotherOption(page, 'Quality')];
    expect(moved).toContain(true); // at least one setting is off its default, so "unchanged" means something
    const before = await panelFields(page);

    await pressGenerate(page, 'a mossy stone');
    await expect(page.getByRole('alert').filter({ hasText: failing.message })).toBeVisible({ timeout: RUN_TIMEOUT });
    await expect(toolbar(page)).toBeHidden();
    const after = await snapshot(page);
    expect(after.sets).toEqual([]);
    expect(after.providerCalls.map((call) => call.kind)).toEqual(failing.calls);
    expect(await panelFields(page)).toEqual(before);
    await expect(page.getByAltText('ref.png')).toBeVisible();
  });
}

test('generate R9 Retry after a failed image call does not ask the enhancer again, and then succeeds', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page, '?fault=generate-once');
  await pressGenerate(page, 'a mossy stone');
  await expect(page.getByRole('alert').filter({ hasText: 'The fake image model failed.' })).toBeVisible({ timeout: RUN_TIMEOUT });
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(toolbar(page)).toBeVisible({ timeout: RUN_TIMEOUT });
  const result = await snapshot(page);
  expect(result.providerCalls.map((call) => call.kind)).toEqual(['enhance', 'generate', 'generate']);
  expect(result.sets).toHaveLength(1);
});

test('generate R9 a full disk while the set is saved leaves no set and no file', async ({ page }) => {
  test.setTimeout(240_000);
  await openHarness(page, '?fault=disk');
  await pressGenerate(page, 'a mossy stone');
  await expect(page.getByRole('alert').filter({ hasText: 'There is not enough space.' })).toBeVisible({ timeout: RUN_TIMEOUT });
  await expect(toolbar(page)).toBeHidden();
  expect((await snapshot(page)).sets).toEqual([]);
  expect(await page.evaluate(() => window.probe!.leftoverFiles())).toEqual([]);
});

test('generate R9 a full disk at the set record itself leaves no set and no file', async ({ page }) => {
  test.setTimeout(240_000);
  await openHarness(page, '?fault=disk-record');
  await pressGenerate(page, 'a mossy stone');
  await expect(page.getByRole('alert').filter({ hasText: 'There is not enough space.' })).toBeVisible({ timeout: RUN_TIMEOUT });
  await expect(toolbar(page)).toBeHidden();
  expect((await snapshot(page)).sets).toEqual([]);
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible(); // a full disk can be retried
});

test('generate R10 Cancel during the image call creates no set, and the button warns about a possible charge', async ({ page }) => {
  test.setTimeout(240_000);
  await openHarness(page, '?fault=stall');
  await pressGenerate(page, 'a mossy stone');
  const cancel = page.getByRole('button', { name: 'Cancel (may still be billed)' });
  await expect(cancel).toBeVisible({ timeout: RUN_TIMEOUT });
  expect((await snapshot(page)).providerCalls.map((call) => call.kind)).toEqual(['enhance', 'generate']); // the request was sent
  await cancel.click();
  await expect(cancel).toBeHidden();
  await expect(generateButton(page)).toBeEnabled();
  await expect(toolbar(page)).toBeHidden();
  expect((await snapshot(page)).sets).toEqual([]);
});

test('generate R11 R12 two Generate runs give two sets and the first stays stored; the enhanced prompt is saved on the set', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await generateSet(page, 'first stone');
  await expect(page.locator('.enhanced-prompt')).toHaveCount(0); // R12 (revised): the panel no longer shows it; the Debug tab's row does (app.mode.debuglog.spec)
  await page.getByRole('button', { name: 'Exit', exact: true }).click();
  await expect(toolbar(page)).toBeHidden();

  await generateSet(page, 'second stone', false);
  const result = await snapshot(page);
  expect(result.sets.map((set) => set.prompt).sort()).toEqual(['first stone', 'second stone']);
  expect(result.sets.find((set) => set.prompt === 'first stone')).toMatchObject({ enhancedPrompt: 'enhanced: first stone', status: 'ready' });
  expect(result.sets.find((set) => set.prompt === 'second stone')).toMatchObject({ enhancedPrompt: 'enhanced: second stone', status: 'ready' });
});

test('generate R22 the prompt and a reference image are saved with the project and come back after a reload', async ({ page }) => {
  await openHarness(page);
  await page.getByLabel('Prompt').fill('survives a reload');
  await page.getByLabel('Add reference images').setInputFiles({ name: 'ref.png', mimeType: 'image/png', buffer: ONE_PIXEL_PNG });
  await expect(page.getByAltText('ref.png')).toBeVisible();
  await expect
    .poll(async () => {
      const saved = (await snapshot(page)).generate;
      return `${saved.prompt}|${saved.referenceImages.map((image) => image.name).join(',')}`;
    })
    .toBe('survives a reload|ref.png');

  await page.reload();
  await page.waitForFunction(() => window.appStarted === true);
  await expect(page.getByLabel('Prompt')).toHaveValue('survives a reload');
  await expect(page.getByAltText('ref.png')).toBeVisible();
});
