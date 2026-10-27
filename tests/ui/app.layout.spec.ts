import { expect, test, type Page } from '@playwright/test';

declare global {
  interface Window {
    appStarted?: boolean;
  }
}

const widthOf = async (page: Page, testId: string): Promise<number> => Math.round((await page.getByTestId(testId).boundingBox())!.width);
const hasSidewaysScroll = (page: Page): Promise<boolean> => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto('/tests/ui/app.shell.html');
  await page.waitForFunction(() => window.appStarted === true);
});

test('viewport-layout R25 an arrow key on a gutter resizes its panel, and a double-click puts it back', async ({ page }) => {
  const gutter = page.getByRole('separator', { name: 'Resize left panel' });
  const start = await widthOf(page, 'shell-left');
  await gutter.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => widthOf(page, 'shell-left')).toBeGreaterThan(start);
  await gutter.dblclick();
  await expect.poll(() => widthOf(page, 'shell-left')).toBe(start);
});

test('viewport-layout R25 the right panel grows with the arrow that moves its gutter left', async ({ page }) => {
  const gutter = page.getByRole('separator', { name: 'Resize right panel' });
  const start = await widthOf(page, 'shell-right');
  await gutter.focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => widthOf(page, 'shell-right')).toBeGreaterThan(start);
});

test('viewport-layout R25 R27 both panels at their widest still leave the viewport its minimum and the page no sideways scroll', async ({ page }) => {
  await page.getByRole('separator', { name: 'Resize left panel' }).focus();
  for (let step = 0; step < 30; step += 1) await page.keyboard.press('ArrowRight');
  await page.getByRole('separator', { name: 'Resize right panel' }).focus();
  for (let step = 0; step < 30; step += 1) await page.keyboard.press('ArrowLeft');
  await expect.poll(() => widthOf(page, 'shell-viewport')).toBeGreaterThanOrEqual(360);
  expect(await hasSidewaysScroll(page)).toBe(false);
});

test('viewport-layout R25 a panel width kept by a gutter is the same after a reload', async ({ page }) => {
  const gutter = page.getByRole('separator', { name: 'Resize left panel' });
  await gutter.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => widthOf(page, 'shell-left')).toBeGreaterThan(296);
  const kept = await widthOf(page, 'shell-left');
  await page.reload();
  await page.waitForFunction(() => window.appStarted === true);
  await expect.poll(() => widthOf(page, 'shell-left')).toBe(kept);
});

test('viewport-layout R27 the right panel never scrolls sideways, even at its narrowest', async ({ page }) => {
  const gutter = page.getByRole('separator', { name: 'Resize right panel' });
  await gutter.focus();
  for (let step = 0; step < 30; step += 1) await page.keyboard.press('ArrowRight');
  const overflow = await page.getByTestId('shell-right').evaluate((panel) => panel.scrollWidth - panel.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('viewport-layout R11 R24 the grid button is in the corner beside Reset view, and toggles', async ({ page }) => {
  await expect(page.getByTestId('viewport-reset')).toBeVisible();
  const grid = page.getByTestId('viewport-grid');
  await expect(grid).toHaveAttribute('aria-pressed', 'true');
  await grid.click();
  await expect(grid).toHaveAttribute('aria-pressed', 'false');
});

test('viewport-layout R11 the four corner buttons sit two by two: gear and camera over Reset view and the grid toggle', async ({ page }) => {
  const box = async (testId: string) => (await page.getByTestId(testId).boundingBox())!;
  const [gear, reset, grid] = [await box('viewport-gear'), await box('viewport-reset'), await box('viewport-grid')];
  const camera = (await page.getByTestId('viewport-corner-buttons').getByRole('button').nth(1).boundingBox())!;
  expect(Math.abs(gear.y - camera.y)).toBeLessThan(2);
  expect(Math.abs(reset.y - grid.y)).toBeLessThan(2);
  expect(reset.y).toBeGreaterThan(gear.y + gear.height - 2);
  expect(Math.abs(reset.x - gear.x)).toBeLessThan(2);
  expect(Math.abs(grid.x - camera.x)).toBeLessThan(2);
});

test('viewport-layout R6 hovering a map in the shading control shows an eye in place of its letter', async ({ page }) => {
  const albedo = page.getByTestId('shell-left').getByRole('radio', { name: 'Albedo' });
  await expect(albedo.locator('.ui-segmented__hover-icon')).toBeHidden();
  await albedo.hover();
  await expect(albedo.locator('.ui-segmented__hover-icon')).toBeVisible();
  await expect(albedo.locator('.ui-segmented__text')).toHaveCSS('visibility', 'hidden');
});

test('viewport-layout R18 toggling a switch low in the gear popover never scrolls the viewport surface, so the canvas keeps filling it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 520 });
  await page.getByTestId('viewport-gear').click();
  const wireframe = page.getByRole('switch', { name: 'Wireframe' });
  await wireframe.scrollIntoViewIfNeeded();
  await wireframe.focus();
  await page.keyboard.press('Space');
  await expect(wireframe).toBeChecked();
  const placement = await page.evaluate(() => {
    const surface = document.querySelector('.viewport-surface') as HTMLElement;
    const canvas = document.querySelector('.viewport-surface__canvas') as HTMLElement;
    return { scrolled: surface.scrollTop + surface.scrollLeft, offset: Math.round(canvas.getBoundingClientRect().top - surface.getBoundingClientRect().top) };
  });
  expect(placement).toEqual({ scrolled: 0, offset: 0 });
});

test('settings R12 the settings page fits a narrow window with no sideways scroll and no page scroll', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 700 });
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'API keys' })).toBeVisible();
  expect(await hasSidewaysScroll(page)).toBe(false);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight)).toBe(true);
});
