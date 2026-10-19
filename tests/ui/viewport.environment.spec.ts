import { expect, test, type Page } from '@playwright/test';

interface EnvironmentHarness {
  setSettings: (patch: Record<string, unknown>) => void;
  fingerprint: () => string;
  centre: () => number[];
  corner: () => number[];
  shownCorner: () => Promise<number[]>;
  draws: () => number;
  settingsEvents: () => { environmentRotationDeg: number; autoRotate: boolean }[];
  projection: () => string;
  toneMapping: () => number;
}
declare global {
  interface Window {
    environmentHarness: EnvironmentHarness;
  }
}

const NEUTRAL_TONE_MAPPING = 7;

const frames = (page: Page, count: number) =>
  page.evaluate(async (n) => {
    for (let i = 0; i < n; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
  }, count);

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/ui/viewport.environment.html');
  await page.waitForFunction(() => window.environmentHarness !== undefined);
});

const set = (page: Page, patch: Record<string, unknown>) => page.evaluate((p) => window.environmentHarness.setSettings(p), patch);
const print = (page: Page) => page.evaluate(() => window.environmentHarness.fingerprint());
const brightness = (pixel: number[]): number => pixel[0]! + pixel[1]! + pixel[2]!;
// The built-in studio is ready once the shiny sphere is no longer black.
const waitForLight = (page: Page) => expect.poll(async () => brightness(await page.evaluate(() => window.environmentHarness.centre()))).toBeGreaterThan(30);

test.describe('environment (R14)', () => {
  test('R14 the built-in studio lights the model from the start, with neutral tone mapping', async ({ page }) => {
    await waitForLight(page);
    expect(await page.evaluate(() => window.environmentHarness.toneMapping())).toBe(NEUTRAL_TONE_MAPPING);
  });

  test('R14 light intensity scales the light: none gives a dark sphere and more gives a brighter one', async ({ page }) => {
    await waitForLight(page);
    const normal = brightness(await page.evaluate(() => window.environmentHarness.centre()));
    await set(page, { environmentIntensity: 0 });
    expect(brightness(await page.evaluate(() => window.environmentHarness.centre()))).toBeLessThan(10);
    await set(page, { environmentIntensity: 2 });
    expect(brightness(await page.evaluate(() => window.environmentHarness.centre()))).toBeGreaterThan(normal);
  });

  test('R14 a file HDRI changes the lighting, is fetched once however often it is chosen, and rotation turns it', async ({ page }) => {
    await waitForLight(page);
    const requests: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('.hdr')) requests.push(request.url());
    });
    const studio = await print(page);
    await set(page, { hdri: 'venice_sunset' });
    await expect.poll(() => print(page)).not.toBe(studio);
    const venice = await print(page);
    await set(page, { environmentRotationDeg: 120 });
    expect(await print(page)).not.toBe(venice);
    await set(page, { environmentRotationDeg: 0, hdri: 'studio' });
    await expect.poll(() => print(page)).toBe(studio);
    await set(page, { hdri: 'venice_sunset' });
    await expect.poll(() => print(page)).toBe(venice);
    expect(requests.filter((url) => url.includes('venice_sunset'))).toHaveLength(1);
  });

  test('R14 the background shows the HDRI when switched on, never for the built-in studio', async ({ page }) => {
    await waitForLight(page);
    await set(page, { backgroundVisible: true });
    expect(brightness(await page.evaluate(() => window.environmentHarness.corner()))).toBeLessThan(10);
    await set(page, { hdri: 'venice_sunset' });
    await expect.poll(async () => brightness(await page.evaluate(() => window.environmentHarness.corner()))).toBeGreaterThan(30);
    await set(page, { backgroundVisible: false });
    expect(brightness(await page.evaluate(() => window.environmentHarness.corner()))).toBeLessThan(10);
  });

  test('R14a with the orthographic camera the backdrop still fills the view, not a small cube in the middle', async ({ page }) => {
    await waitForLight(page);
    await set(page, { projection: 'orthographic', hdri: 'venice_sunset', backgroundVisible: true });
    await expect.poll(async () => brightness(await page.evaluate(() => window.environmentHarness.shownCorner()))).toBeGreaterThan(30);
    await set(page, { backgroundVisible: false });
    expect(brightness(await page.evaluate(() => window.environmentHarness.shownCorner()))).toBeLessThan(10);
  });

  test('R14 an HDRI that cannot be loaded leaves the current lighting as it was', async ({ page }) => {
    await waitForLight(page);
    const before = await print(page);
    await set(page, { hdri: 'not_in_the_catalog' });
    await frames(page, 5);
    expect(await print(page)).toBe(before);
  });

  test('R14 auto-rotate turns the light on its own, draws only while on, and on stopping reports where it stopped', async ({ page }) => {
    await waitForLight(page);
    const studio = await print(page);
    await set(page, { hdri: 'venice_sunset' });
    await expect.poll(() => print(page)).not.toBe(studio);
    const still = await print(page);
    await set(page, { autoRotate: true });
    await expect.poll(() => print(page)).not.toBe(still);
    await set(page, { autoRotate: false });
    const events = await page.evaluate(() => window.environmentHarness.settingsEvents());
    expect(events).toHaveLength(1);
    expect(events[0]!.autoRotate).toBe(false);
    expect(events[0]!.environmentRotationDeg).toBeGreaterThan(0);
    await frames(page, 3); // lets the last requested draw happen
    const draws = await page.evaluate(() => window.environmentHarness.draws());
    const stopped = await print(page);
    await frames(page, 20);
    expect(await page.evaluate(() => window.environmentHarness.draws())).toBe(draws + 1); // only the print above
    expect(await print(page)).toBe(stopped);
  });

  test('R14 the camera projection in the settings is applied to the viewport', async ({ page }) => {
    await set(page, { projection: 'orthographic' });
    expect(await page.evaluate(() => window.environmentHarness.projection())).toBe('orthographic');
    await set(page, { projection: 'perspective' });
    expect(await page.evaluate(() => window.environmentHarness.projection())).toBe('perspective');
  });
});
