import { expect, test, type Page } from '@playwright/test';
import { buildGlb } from '../support/buildGlb';
import { createProjectFromModel } from './newProjectSupport';

// Two separate quads: two elements, four triangles.
const quad = (name: string, x: number) => ({ name, positions: [x, 0, 0, x + 2, 0, 0, x + 2, 2, 0, x, 2, 0], indices: [0, 1, 2, 0, 2, 3], uvs: [0, 0, 1, 0, 1, 1, 0, 1] });
const MODEL = Buffer.from(buildGlb([quad('left', -2.1), quad('right', 0.1)]));

async function openProjectWithModel(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto('/tests/ui/app.shell.html');
  await page.waitForFunction(() => window.appStarted === true);
  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  await expect(page.getByTestId('list-view')).toBeVisible();
  await createProjectFromModel(page, { name: 'heads.glb', mimeType: 'model/gltf-binary', buffer: MODEL });
  await expect(page.getByTestId('viewport-stats')).toContainText('Triangles 4');
}

const editButton = (page: Page) => page.getByTestId('viewport-edit-mesh');
const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Mesh edit tools' });

// A Ctrl+click on a grid of points over the canvas until one reports a hidden element in the status line or the toolbar's Undo turns on.
async function hideSomething(page: Page): Promise<void> {
  const box = (await page.getByTestId('viewport').locator('canvas').boundingBox())!;
  const undo = toolbar(page).getByRole('button', { name: 'Undo' });
  for (const fy of [0.5, 0.4, 0.6, 0.3, 0.7]) {
    for (const fx of [0.5, 0.4, 0.6, 0.3, 0.7]) {
      await page.keyboard.down('Control');
      await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
      await page.keyboard.up('Control');
      if (await undo.isEnabled()) return;
    }
  }
  throw new Error('no element was hidden');
}

test('R1 R3 the Edit mesh button opens the toolbar and R4 Cancel closes it without a confirm when nothing changed', async ({ page }) => {
  await openProjectWithModel(page);
  await editButton(page).click();
  await expect(toolbar(page)).toBeVisible();
  await expect(toolbar(page).getByRole('button', { name: 'Apply' })).toHaveCount(0); // R3: Esc applies, there is no Apply button
  await toolbar(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(toolbar(page)).toHaveCount(0);
});

test('R19 Merge by distance opens a panel with a field and an apply button, and its report is not hidden behind the toolbar', async ({ page }) => {
  await openProjectWithModel(page);
  await editButton(page).click();
  await toolbar(page).getByRole('button', { name: 'Merge by distance' }).click();
  await expect(page.getByRole('textbox', { name: 'Merge distance' })).toHaveValue('0.001');
  await page.getByRole('button', { name: 'Apply merge' }).click();
  const report = page.getByRole('status');
  await expect(report).toBeVisible();
  const reportBox = (await report.boundingBox())!;
  const toolbarBox = (await toolbar(page).boundingBox())!;
  expect(reportBox.y + reportBox.height).toBeLessThanOrEqual(toolbarBox.y);
});

test('R9 Esc in the merge field closes the panel and leaves the mode open', async ({ page }) => {
  await openProjectWithModel(page);
  await editButton(page).click();
  await toolbar(page).getByRole('button', { name: 'Merge by distance' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('textbox', { name: 'Merge distance' })).toHaveCount(0);
  await expect(toolbar(page)).toBeVisible();
});

test('R2 the panels are inert while the mode is open', async ({ page }) => {
  await openProjectWithModel(page);
  await editButton(page).click();
  await expect(page.getByTestId('shell-right')).toHaveAttribute('inert', '');
  await expect(page.getByTestId('shell-left')).toHaveAttribute('inert', '');
});

test('R4 Cancel after an edit asks first and drops the edit', async ({ page }) => {
  await openProjectWithModel(page);
  await editButton(page).click();
  await hideSomething(page);
  await toolbar(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog', { name: 'Discard the edits?' })).toBeVisible();
  await page.getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(toolbar(page)).toHaveCount(0);
});

test('R25 Apply swaps the edited model in with no loading screen', async ({ page }) => {
  await openProjectWithModel(page);
  await editButton(page).click();
  await hideSomething(page);
  await page.evaluate(() => {
    const seen = { loading: false };
    (window as unknown as { loadingSeen: typeof seen }).loadingSeen = seen;
    new MutationObserver(() => {
      if (document.body.innerText.includes('Loading model')) seen.loading = true;
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await page.keyboard.press('Escape');
  await expect(toolbar(page)).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId('viewport-stats')).toContainText('Triangles 2');
  await page.waitForTimeout(300); // a reload would show its loading screen about now
  expect(await page.evaluate(() => (window as unknown as { loadingSeen: { loading: boolean } }).loadingSeen.loading)).toBe(false);
  await expect(editButton(page)).toBeEnabled(); // the swapped-in model can be edited again
});

test('R25 the swapped-in model is edited again: Show all and Apply bring every triangle back, and a new hide applies on top', async ({ page }) => {
  await openProjectWithModel(page);
  await editButton(page).click();
  await hideSomething(page);
  await page.keyboard.press('Escape');
  await expect(toolbar(page)).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId('viewport-stats')).toContainText('Triangles 2');

  await editButton(page).click();
  await expect(toolbar(page)).toBeVisible();
  await toolbar(page).getByRole('button', { name: 'Show all' }).click();
  await page.keyboard.press('Escape');
  await expect(toolbar(page)).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId('viewport-stats')).toContainText('Triangles 4');

  await editButton(page).click();
  await hideSomething(page);
  await page.keyboard.press('Escape');
  await expect(toolbar(page)).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId('viewport-stats')).toContainText('Triangles 2');
});

// The edited model's file cannot be written while window.failEditedWrites is true.
async function failEditedModelWrites(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as { failEditedWrites: boolean }).failEditedWrites = true;
    const original = FileSystemFileHandle.prototype.createWritable;
    FileSystemFileHandle.prototype.createWritable = function (this: FileSystemFileHandle, ...args) {
      if ((window as unknown as { failEditedWrites: boolean }).failEditedWrites && this.name.startsWith('model-edit-')) return Promise.reject(new Error('disk full'));
      return original.apply(this, args);
    };
  });
}

test('R33 a failed store keeps the edited model, blocks everything, and Retry stores it', async ({ page }) => {
  await failEditedModelWrites(page);
  await openProjectWithModel(page);
  await editButton(page).click();
  await hideSomething(page);
  await page.keyboard.press('Escape');
  await expect(toolbar(page)).toHaveCount(0, { timeout: 10_000 });
  const failed = page.getByTestId('mesh-edit-save-failed');
  await expect(failed).toBeVisible({ timeout: 10_000 });
  await expect(editButton(page)).toBeDisabled();

  await page.evaluate(() => ((window as unknown as { failEditedWrites: boolean }).failEditedWrites = false));
  await failed.getByRole('button', { name: 'Retry' }).click();
  await expect(failed).toHaveCount(0, { timeout: 10_000 });
  await expect(editButton(page)).toBeEnabled({ timeout: 10_000 });
  await expect(page.getByTestId('viewport-stats')).toContainText('Triangles 2');
});

test('R33 Discard edits shows the stored model again', async ({ page }) => {
  await failEditedModelWrites(page);
  await openProjectWithModel(page);
  await editButton(page).click();
  await hideSomething(page);
  await page.keyboard.press('Escape');
  const failed = page.getByTestId('mesh-edit-save-failed');
  await expect(failed).toBeVisible({ timeout: 10_000 });
  await failed.getByRole('button', { name: 'Discard edits' }).click();
  await expect(failed).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByTestId('viewport-stats')).toContainText('Triangles 4', { timeout: 10_000 });
  await expect(editButton(page)).toBeEnabled({ timeout: 10_000 });
});

test('R9 R25 R26 Esc applies the edit and closes the mode, and Restore original brings the first model back', async ({ page }) => {
  await openProjectWithModel(page);
  await editButton(page).click();
  await hideSomething(page);
  await page.keyboard.press('Escape');
  await expect(toolbar(page)).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId('viewport-stats')).toContainText('Triangles 2'); // R13: the counts are of the visible triangles

  await editButton(page).click();
  const restore = toolbar(page).getByRole('button', { name: 'Restore original' });
  await expect(restore).toBeEnabled();
  await restore.click();
  await page.getByRole('dialog', { name: 'Restore the original model?' }).getByRole('button', { name: 'Restore' }).click();
  await expect(toolbar(page)).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId('viewport-stats')).toContainText('Triangles 4');
});
