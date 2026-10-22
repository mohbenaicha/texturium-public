import { expect, test, type Page } from '@playwright/test';
import { dragAcrossModel, exitMode, generateSet, openHarness, paintStroke, RUN_TIMEOUT, snapshot, switchToLayerMode, toolbar, viewportCanvas } from './appModeSupport';

declare global {
  interface Window {
    loseContext?: { loseContext(): void; restoreContext(): void };
  }
}

// Forces a graphics context loss on the viewport's canvas; the restore is a separate step so the test can look at the mode in between.
async function loseContext(page: Page): Promise<void> {
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="viewport"] canvas')!;
    const extension = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    window.loseContext = extension;
    extension.loseContext();
  });
}
const restoreContext = (page: Page): Promise<void> => page.evaluate(() => window.loseContext!.restoreContext());

// A set with one brush stroke and one layer-weight change, both saved by the autosave before the test looks at the store.
async function editedSet(page: Page, prompt: string) {
  await generateSet(page, prompt);
  await paintStroke(page);
  await switchToLayerMode(page);
  await dragAcrossModel(page, { ctrl: true });
  await expect.poll(async () => (await snapshot(page)).sets[0]!.brushTiles, { timeout: 15_000 }).toBeGreaterThan(0);
  await expect.poll(async () => (await snapshot(page)).sets[0]!.layerValues.some((value) => value !== 0.5), { timeout: 15_000 }).toBe(true);
  return (await snapshot(page)).sets[0]!;
}

test('viewport R23 mode R38 a lost and restored context rebuilds the set: the same edits, undo still works and the model is drawn again', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  const before = await editedSet(page, 'context loss');
  const drawnBefore = (await viewportCanvas(page).screenshot()).length;

  await loseContext(page);
  await expect(toolbar(page)).toContainText('Rebuilding graphics');
  await expect(page.getByText('Call rebuild()')).toHaveCount(0); // the engine's developer text is not shown
  await restoreContext(page);
  await expect(toolbar(page).getByRole('button', { name: 'Exit', exact: true })).toBeEnabled({ timeout: RUN_TIMEOUT });
  await expect(toolbar(page)).not.toContainText('Rebuilding graphics', { timeout: RUN_TIMEOUT });
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect((await viewportCanvas(page).screenshot()).length).toBeGreaterThan(drawnBefore * 0.5); // not blank

  await page.keyboard.press('Control+z'); // the history survived: this undoes the layer-weight change
  await exitMode(page);
  const after = (await snapshot(page)).sets[0]!;
  expect(after.tilesHash).toBe(before.tilesHash); // the brush maps came back
  expect(after.layerValues).not.toEqual(before.layerValues);
});

test('viewport R23 a failed rebuild shows the error and Exit still works', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page, '?fault=rebuild-failed');
  await generateSet(page, 'rebuild fails');
  await loseContext(page);
  await expect(toolbar(page)).toContainText('Rebuilding graphics');
  await restoreContext(page);
  await expect(page.getByRole('alert').filter({ hasText: 'The fake rebuild failed.' })).toBeVisible();
  await exitMode(page);
  expect((await snapshot(page)).sets[0]).toMatchObject({ prompt: 'rebuild fails' });
});

test('viewport R23 a context that is never restored leaves Exit working', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await generateSet(page, 'never restored');
  await loseContext(page);
  await expect(toolbar(page)).toContainText('Rebuilding graphics');
  await exitMode(page);
});
