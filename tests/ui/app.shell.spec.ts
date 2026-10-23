import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { buildGlb } from '../support/buildGlb';
import { buildTexturedQuadGlb } from '../viewport/glbBuilder';

const ONE_PIXEL_PNG = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));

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
  await expect(page.getByTestId('status-bar')).toContainText('Triangles 2');
  await expect(page.getByTestId('status-bar')).toContainText('UV: from file');
});

test('projects R9 a GLB picked on the list becomes a project that opens with its counts', async ({ page }) => {
  await page.getByRole('button', { name: 'Open project' }).click();
  await expect(page.getByTestId('list-view')).toBeVisible();
  const quad = { name: 'Quad', positions: [0, 0, 0, 2, 0, 0, 2, 2, 0, 0, 2, 0], indices: [0, 1, 2, 0, 2, 3], uvs: [0, 0, 1, 0, 1, 1, 0, 1] };
  await page.getByTestId('model-file-input').setInputFiles({ name: 'picked.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(buildGlb([quad])) });
  await expect(page.getByTestId('app-shell')).toBeVisible();
  await expect(page.getByTestId('status-bar')).toContainText('Triangles 2');
  await expect(page.getByRole('alert')).toHaveCount(0);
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

const storedThumbnails = (page: Page, action: 'count' | 'clear'): Promise<number> =>
  page.evaluate(
    (what) =>
      new Promise<number>((resolve, reject) => {
        const opening = indexedDB.open('projects');
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const database = opening.result;
          const transaction = database.transaction('thumbnails', what === 'clear' ? 'readwrite' : 'readonly');
          const request = what === 'clear' ? transaction.objectStore('thumbnails').clear() : transaction.objectStore('thumbnails').count();
          transaction.oncomplete = () => {
            database.close();
            resolve(what === 'clear' ? 0 : (request.result as number));
          };
          transaction.onerror = () => reject(transaction.error);
        };
      }),
    action,
  );

test('projects R7 a thumbnail is stored as soon as the project has loaded, without closing it', async ({ page }) => {
  await expect.poll(() => storedThumbnails(page, 'count')).toBe(1);
});

test('projects R7 closing a project stores a fresh thumbnail', async ({ page }) => {
  await expect.poll(() => storedThumbnails(page, 'count')).toBe(1);
  await storedThumbnails(page, 'clear');
  expect(await storedThumbnails(page, 'count')).toBe(0);
  await page.getByRole('button', { name: 'Open project' }).click();
  await expect(page.getByTestId('project-card').getByRole('img')).toBeVisible();
  expect(await storedThumbnails(page, 'count')).toBe(1);
});

test('projects R4 a second tab on the same project is read-only with a banner and saves no thumbnail, and the first tab is not affected', async ({ page, context }) => {
  const banner = (target: Page) => target.getByText('This project is open in another tab, so changes are not saved here.');
  await expect(page.getByTestId('status-bar')).toContainText('Triangles 2');
  await expect.poll(() => storedThumbnails(page, 'count')).toBe(1);
  await expect(banner(page)).toHaveCount(0);
  await storedThumbnails(page, 'clear');
  const second = await context.newPage();
  await second.setViewportSize({ width: 1280, height: 760 });
  await second.goto('/tests/ui/app.shell.html');
  await second.waitForFunction(() => window.appStarted === true);
  await expect(banner(second)).toBeVisible();
  await expect(second.getByTestId('status-bar')).toContainText('Triangles 2');
  await second.waitForTimeout(500);
  expect(await storedThumbnails(page, 'count')).toBe(0); // the read-only tab stored none
  await expect(banner(page)).toHaveCount(0);
  await second.close();
  await expect(async () => {
    await page.reload();
    await page.waitForFunction(() => window.appStarted === true);
    await expect(page.getByTestId('status-bar')).toContainText('Triangles 2');
    await expect(banner(page)).toHaveCount(0); // the first tab let go when it reloaded; the lock is free again
  }).toPass();
});

test('projects R2 a new project asks the browser to keep storage, and low space shows a warning whose Export project downloads a zip', async ({ page }) => {
  await page.addInitScript(() => {
    const counter = window as unknown as { persistCalls?: number; showSaveFilePicker?: unknown };
    counter.persistCalls = 0;
    navigator.storage.persisted = async () => false;
    navigator.storage.persist = async () => {
      counter.persistCalls = (counter.persistCalls ?? 0) + 1;
      return true;
    };
    navigator.storage.estimate = async () => ({ usage: 950e6, quota: 1000e6 });
    delete counter.showSaveFilePicker; // the link download works unattended
  });
  await page.reload();
  await page.waitForFunction(() => window.appStarted === true);
  const warning = page.getByText('Browser storage is almost full');
  await expect(warning).toBeVisible();
  await page.getByRole('button', { name: 'Open project' }).click();
  await expect(page.getByTestId('list-view')).toBeVisible();
  const quad = { name: 'Quad', positions: [0, 0, 0, 2, 0, 0, 2, 2, 0, 0, 2, 0], indices: [0, 1, 2, 0, 2, 3], uvs: [0, 0, 1, 0, 1, 1, 0, 1] };
  await page.getByTestId('model-file-input').setInputFiles({ name: 'low space.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(buildGlb([quad])) });
  await expect(page.getByTestId('status-bar')).toContainText('Triangles 2');
  expect(await page.evaluate(() => (window as unknown as { persistCalls: number }).persistCalls)).toBe(1);
  await expect(warning).toBeVisible();
  const downloading = page.waitForEvent('download');
  await page.getByTestId('right-panel').getByRole('button', { name: 'Export project' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('low space.texturelab.zip');
  const zipPath = await download.path();
  expect(readFileSync(zipPath).subarray(0, 2).toString('latin1')).toBe('PK');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('projects R2 with plenty of space no storage warning is shown', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.storage.estimate = async () => ({ usage: 5e6, quota: 100e9 });
  });
  await page.reload();
  await page.waitForFunction(() => window.appStarted === true);
  await expect(page.getByTestId('status-bar')).toContainText('Triangles 2');
  await expect(page.getByText('Browser storage is almost full')).toHaveCount(0);
});

test('projects R9 a textured GLB is imported with its textures stored and opens without an error', async ({ page }) => {
  await page.getByRole('button', { name: 'Open project' }).click();
  await expect(page.getByTestId('list-view')).toBeVisible();
  await page.getByTestId('model-file-input').setInputFiles({ name: 'textured.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(buildTexturedQuadGlb(ONE_PIXEL_PNG, ONE_PIXEL_PNG)) });
  await expect(page.getByTestId('app-shell')).toBeVisible();
  await expect(page.getByTestId('status-bar')).toContainText('Triangles 2');
  await expect(page.getByRole('alert')).toHaveCount(0);
  const textureCount = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const opening = indexedDB.open('projects');
        opening.onsuccess = () => {
          const read = opening.result.transaction('projects', 'readonly').objectStore('projects').getAll();
          read.onsuccess = () => {
            opening.result.close();
            const records = read.result as { name: string; textures: unknown[] }[];
            resolve(records.find((record) => record.name === 'textured')?.textures.length ?? -1);
          };
        };
      }),
  );
  expect(textureCount).toBeGreaterThan(0);
});

test('R6 a model with no pictures says so in the Textures tab', async ({ page }) => {
  await expect(page.getByTestId('status-bar')).toContainText('Triangles');
  await expect(page.getByText('This model has no textures.')).toBeVisible();
});

test('R6 a textured model shows its material with the picture size, and a click opens and closes the large card', async ({ page }) => {
  await page.getByRole('button', { name: 'Open project' }).click();
  await expect(page.getByTestId('list-view')).toBeVisible();
  await page.getByTestId('model-file-input').setInputFiles({ name: 'textured.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(buildTexturedQuadGlb(ONE_PIXEL_PNG, ONE_PIXEL_PNG)) });
  await expect(page.getByTestId('status-bar')).toContainText('Triangles 2');
  const left = page.getByTestId('shell-left');
  await expect(left.getByTestId('texture-caption').first()).toHaveText('Albedo 1 x 1');
  await expect(left.locator('img').first()).toBeVisible();
  await left.getByRole('button', { name: /^Open Albedo of / }).click();
  const card = page.getByRole('dialog');
  await expect(card).toContainText('Size: 1 x 1');
  await expect(card).toContainText('Colour space: sRGB');
  await card.getByRole('button', { name: 'Close' }).click();
  await expect(card).toHaveCount(0);
});

test('R7 the UV tab draws the layout, and the zoom slider makes it bigger', async ({ page }) => {
  await expect(page.getByTestId('status-bar')).toContainText('Triangles');
  await page.getByRole('tab', { name: 'UV' }).click();
  const canvas = page.getByRole('img', { name: 'UV layout' });
  await expect(canvas).toBeVisible();
  const drawn = await canvas.evaluate((element) => {
    const { width, height } = element as HTMLCanvasElement;
    const data = (element as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, width, height).data;
    return data.some((value, position) => position % 4 === 3 && value > 0);
  });
  expect(drawn).toBe(true);
  const before = (await canvas.boundingBox())!.width;
  await page.getByRole('slider', { name: 'Zoom' }).fill('200');
  await expect.poll(async () => (await canvas.boundingBox())!.width).toBeGreaterThan(before * 1.9);
  await expect(page.getByRole('button', { name: 'Re-unwrap' })).toBeDisabled();
});

test('R7 a model without UVs shows "No UVs yet" in the UV tab', async ({ page }) => {
  await page.getByRole('button', { name: 'Open project' }).click();
  await expect(page.getByTestId('list-view')).toBeVisible();
  const quad = { name: 'Quad', positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], indices: [0, 1, 2, 0, 2, 3] };
  await page.getByTestId('model-file-input').setInputFiles({ name: 'no-uvs.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(buildGlb([quad])) });
  await expect(page.getByTestId('status-bar')).toContainText('UV: none');
  await page.getByRole('tab', { name: 'UV' }).click();
  await expect(page.getByText('No UVs yet')).toBeVisible();
  await expect(page.getByTestId('left-panel').getByRole('button', { name: 'Generate UV' })).toBeDisabled();
});

test('R12 R14 changing a gear setting keeps the orthographic camera chosen with the camera icon', async ({ page }) => {
  await page.getByTestId('viewport-camera').click();
  await expect(page.getByTestId('viewport-camera')).toHaveAttribute('aria-label', /Orthographic camera/);
  await page.getByTestId('viewport-gear').click();
  await page.getByText('Wireframe').click();
  await expect(page.getByRole('switch', { name: 'Wireframe' })).toBeChecked();
  await expect(page.getByTestId('viewport-camera')).toHaveAttribute('aria-label', /Orthographic camera/);
});

test('projects R7 R8 a stored project can be renamed and deleted from the list', async ({ page }) => {
  await page.getByRole('button', { name: 'Open project' }).click();
  const card = page.getByTestId('project-card');
  await expect(card).toContainText('Harness project');
  await expect(card).toContainText('2 triangles');
  await expect(card.getByRole('img')).toBeVisible(); // the thumbnail saved when the project was closed
  await card.getByRole('button', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: 'Project name' }).fill('Renamed project');
  await page.keyboard.press('Enter');
  await expect(card).toContainText('Renamed project');
  await page.reload();
  await expect(page.getByTestId('project-card')).toContainText('Renamed project');
  await page.getByTestId('project-card').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('dialog')).toContainText('This cannot be undone');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('No projects yet.')).toBeVisible();
  await expect(page.getByTestId('project-card')).toHaveCount(0);
});

test('projects R6 the open project is in the address, and a refresh reopens the same project in normal mode', async ({ page }) => {
  const hash = await page.evaluate(() => window.location.hash);
  expect(hash).toMatch(/^#\/p\/.+/);
  await page.reload();
  await page.waitForFunction(() => window.appStarted === true);
  expect(await page.evaluate(() => window.location.hash)).toBe(hash);
  await expect(page.getByTestId('app-shell')).toBeVisible();
  await expect(page.getByTestId('status-bar')).toContainText('Triangles 2');
  await expect(page.getByRole('toolbar', { name: 'Projection tools' })).toHaveCount(0);
});

test('projects R5 Open project goes to the list and the next start lands on the list', async ({ page }) => {
  await page.getByRole('button', { name: 'Open project' }).click();
  await expect(page.getByTestId('list-view')).toBeVisible();
  await page.goto('/tests/ui/app.shell.html#/');
  await page.waitForFunction(() => window.appStarted === true);
  await expect(page.getByTestId('list-view')).toBeVisible();
});
