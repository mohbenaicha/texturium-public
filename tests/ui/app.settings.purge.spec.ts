import { expect, test, type Page } from '@playwright/test';

declare global {
  interface Window {
    appStarted?: boolean;
  }
}

// The app shell harness (one project, a quad, is open): Settings -> Storage -> Delete all data (settings R13) in the real app and store.
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto('/tests/ui/app.shell.html');
  await page.waitForFunction(() => window.appStarted === true);
});

const projectCount = (page: Page): Promise<number> =>
  page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const opening = indexedDB.open('projects');
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const count = opening.result.transaction('projects', 'readonly').objectStore('projects').count();
          count.onsuccess = () => {
            opening.result.close();
            resolve(count.result);
          };
          count.onerror = () => reject(count.error);
        };
      }),
  );
const savedWireframe = (page: Page): Promise<boolean> =>
  page.evaluate(
    () =>
      new Promise<boolean>((resolve, reject) => {
        const opening = indexedDB.open('projects');
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const read = opening.result.transaction('settings', 'readonly').objectStore('settings').get('app');
          read.onsuccess = () => {
            opening.result.close();
            resolve((read.result as { viewport?: { wireframe?: boolean } } | undefined)?.viewport?.wireframe === true);
          };
          read.onerror = () => reject(read.error);
        };
      }),
  );

// The key vault is its own database; a marker record stands in for the saved API keys (settings R13: they stay).
const vaultMarker = (page: Page, mode: 'put' | 'has'): Promise<boolean> =>
  page.evaluate(
    (action) =>
      new Promise<boolean>((resolve, reject) => {
        const opening = indexedDB.open('texture-lab-keys', 1);
        opening.onupgradeneeded = () => opening.result.createObjectStore('vault');
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const store = opening.result.transaction('vault', action === 'put' ? 'readwrite' : 'readonly').objectStore('vault');
          const request = action === 'put' ? store.put('kept', 'purge-marker') : store.get('purge-marker');
          request.onsuccess = () => {
            opening.result.close();
            resolve(request.result === 'kept' || action === 'put');
          };
          request.onerror = () => reject(request.error);
        };
      }),
    mode,
  );

test('settings R13 Delete all data asks first, then removes every project, keeps the settings, and Back lands on the empty project list', async ({ page }) => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('link', { name: 'Viewport' }).click();
  await page.getByText('Wireframe').click();
  await expect.poll(() => savedWireframe(page)).toBe(true);
  expect(await projectCount(page)).toBe(1);
  await vaultMarker(page, 'put');

  await page.getByRole('link', { name: 'Storage' }).click();
  const usage = page.getByRole('group', { name: 'Usage' });
  await usage.getByRole('button', { name: 'Delete all data' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete all 1 project?' });
  await expect(dialog).toContainText('Settings and the saved API keys stay');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();

  await dialog.getByRole('button', { name: 'Cancel' }).click(); // cancel deletes nothing
  await expect(dialog).toBeHidden();
  expect(await projectCount(page)).toBe(1);

  await usage.getByRole('button', { name: 'Delete all data' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete all' }).click();
  await expect(usage.getByText('All projects were deleted.')).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(await projectCount(page)).toBe(0);
  expect(await savedWireframe(page)).toBe(true); // Settings stay
  expect(await vaultMarker(page, 'has')).toBe(true); // the saved API keys stay

  await usage.getByRole('button', { name: 'Delete all data' }).click();
  await expect(usage.getByText('There are no projects to delete.')).toBeVisible();

  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page).toHaveURL(/#\/projects$/); // the remembered project is gone
});
