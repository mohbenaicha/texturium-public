import { expect, test } from '@playwright/test';

declare global {
  interface Window {
    appStarted?: boolean;
  }
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto('/tests/ui/app.shell.html');
  await page.waitForFunction(() => window.appStarted === true);
});

test('R4 R5 R9 R10 an open project shows the five regions with their content', async ({ page }) => {
  for (const region of ['shell-top', 'shell-left', 'shell-viewport', 'shell-right', 'shell-status']) {
    await expect(page.getByTestId(region)).toBeVisible();
  }
  await expect(page.getByTestId('top-bar').getByText('Texture Lab')).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Shading mode' }).getByRole('radio')).toHaveText(['Shaded', 'Albedo', 'Normal', 'Rough', 'Metal']);
  await expect(page.getByRole('tablist', { name: 'Left panel' }).getByRole('tab')).toHaveText(['Textures', 'UV', 'Projections']);
  await expect(page.getByTestId('status-bar')).toContainText('No model');
  await expect(page.getByTestId('status-bar')).toContainText('UV: none');
});

test('R5 the left panel switches tabs', async ({ page }) => {
  await page.getByRole('tab', { name: 'UV' }).click();
  await expect(page.getByRole('tab', { name: 'UV' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Textures' })).toHaveAttribute('aria-selected', 'false');
});

test('R4 the viewport canvas fills the centre region', async ({ page }) => {
  const region = await page.getByTestId('shell-viewport').boundingBox();
  const canvas = await page.getByTestId('viewport').locator('canvas').boundingBox();
  expect(region).not.toBeNull();
  expect(canvas).not.toBeNull();
  expect(Math.abs(canvas!.width - region!.width)).toBeLessThan(2);
  expect(Math.abs(canvas!.height - region!.height)).toBeLessThan(2);
});

test('R14 a viewport setting changed in the gear popover is still there after a reload', async ({ page }) => {
  await page.getByTestId('viewport-gear').click();
  await page.getByText('Wireframe').click();
  await expect(page.getByRole('switch', { name: 'Wireframe' })).toBeChecked();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<boolean>((resolve) => {
            const opening = indexedDB.open('projects');
            opening.onerror = () => resolve(false);
            opening.onsuccess = () => {
              const read = opening.result.transaction('settings', 'readonly').objectStore('settings').get('app');
              read.onsuccess = () => {
                opening.result.close();
                resolve((read.result as { viewport?: { wireframe?: boolean } } | undefined)?.viewport?.wireframe === true);
              };
              read.onerror = () => resolve(false);
            };
          }),
      ),
    )
    .toBe(true);
  await page.reload();
  await page.waitForFunction(() => window.appStarted === true);
  await page.getByTestId('viewport-gear').click();
  await expect(page.getByRole('switch', { name: 'Wireframe' })).toBeChecked();
});

test('projects R5 Open project goes to the list and the next start lands on the list', async ({ page }) => {
  await page.getByRole('button', { name: 'Open project' }).click();
  await expect(page.getByTestId('list-view')).toBeVisible();
  await page.goto('/tests/ui/app.shell.html#/');
  await page.waitForFunction(() => window.appStarted === true);
  await expect(page.getByTestId('list-view')).toBeVisible();
});
