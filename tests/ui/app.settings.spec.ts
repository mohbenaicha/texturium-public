import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

declare global {
  interface Window {
    appStarted?: boolean;
  }
}

// The app shell harness: one project (a quad) is open, and the real app, store and key vault run in Chrome.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker; // the link download works unattended
  });
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto('/tests/ui/app.shell.html');
  await page.waitForFunction(() => window.appStarted === true);
});

const settingsView = (page: Page) => page.getByTestId('settings-view');
const savedViewport = (page: Page): Promise<boolean> =>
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
  );

test('settings R1 R2 R9 Settings opens from the top bar, lists the five sections, shows the shortcut groups, and Back returns to the open project', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(settingsView(page)).toHaveAttribute('data-section', 'api-keys');
  await expect(page.getByRole('navigation', { name: 'Settings sections' }).getByRole('link')).toHaveText(['API keys', 'Models', 'Viewport', 'Shortcuts', 'Storage']);
  await expect(page.getByRole('group', { name: 'Gemini' })).toBeVisible();
  await page.getByRole('link', { name: 'Shortcuts' }).click();
  await expect(settingsView(page)).toHaveAttribute('data-section', 'shortcuts');
  for (const heading of ['Viewport', 'Projection mode', 'Brush mode', 'Layer mode']) await expect(page.getByRole('heading', { name: new RegExp(`^${heading}`) }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByTestId('viewport-stats')).toContainText('Triangles 2');
});

test('settings R8 a viewport setting changed under Settings is saved and is on in the project afterwards', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('link', { name: 'Viewport' }).click();
  await page.getByText('Wireframe').click();
  await expect(page.getByRole('switch', { name: 'Wireframe' })).toBeChecked();
  await expect.poll(() => savedViewport(page)).toBe(true);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByTestId('viewport-stats')).toContainText('Triangles 2');
  await page.getByTestId('viewport-gear').click();
  await expect(page.getByRole('switch', { name: 'Wireframe' })).toBeChecked();
});

test('settings R8 Reset to defaults puts the setting back', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('link', { name: 'Viewport' }).click();
  await page.getByText('Wireframe').click();
  await expect.poll(() => savedViewport(page)).toBe(true);
  await page.getByRole('button', { name: 'Reset to defaults' }).click();
  await expect(page.getByRole('switch', { name: 'Wireframe' })).not.toBeChecked();
  await expect.poll(() => savedViewport(page)).toBe(false);
});

test('settings R10 the Storage section shows the usage and answers Keep my data in words', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('link', { name: 'Storage' }).click();
  await expect(page.getByText(/ of .* used$|^Usage unknown$/)).toBeVisible();
  await page.getByRole('button', { name: 'Keep my data' }).click();
  await expect(page.getByText(/Your browser will keep this site's data\.|The browser did not agree/)).toBeVisible();
});

test('projects R12 R13 settings R11 an exported project imports as a second project from the list and from Settings, and a file that is not a project zip is refused', async ({ page }) => {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export project' }).click();
  const zipPath = await (await downloading).path();
  expect(readFileSync(zipPath).subarray(0, 2).toString('latin1')).toBe('PK');

  await page.getByRole('button', { name: 'Projects', exact: true }).click();
  await expect(page.getByTestId('list-view')).toBeVisible();
  await expect(page.getByTestId('project-card')).toHaveCount(1);
  await page.getByTestId('project-zip-input').setInputFiles(zipPath);
  await expect(page.getByText(/^Imported .*\.$/)).toBeVisible();
  await expect(page.getByTestId('project-card')).toHaveCount(2);

  await page.getByTestId('project-zip-input').setInputFiles({ name: 'not-a-project.zip', mimeType: 'application/zip', buffer: Buffer.from('this is not a zip file') });
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByTestId('project-card')).toHaveCount(2);

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('link', { name: 'Storage' }).click();
  await page.getByTestId('project-zip-input').setInputFiles(zipPath);
  await expect(page.getByText(/^Imported .*\.$/)).toBeVisible();
  await expect(page.getByText('Imported projects appear in the project list.')).toBeVisible();
});
