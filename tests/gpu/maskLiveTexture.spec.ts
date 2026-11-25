import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

test('mask-bake-session R10 a picture replaced in place shows the new pixels, at the same size and at another size, with no GL error', async ({ page }) => {
  const result = await page.evaluate(() => window.harness.liveTextureReplaceFixture());
  expect(result.errorMessage).toBeUndefined();
  expect(result.ok).toBe(true);
  const [first, green, blue, yellow] = result.steps;
  expect(first!.pixel[0]).toBeGreaterThan(200);
  expect(green!.pixel[1]).toBeGreaterThan(200);
  expect(green!.pixel[0]).toBeLessThan(40);
  expect(blue!.pixel[2]).toBeGreaterThan(200);
  expect(blue!.pixel[0]).toBeLessThan(40);
  expect(yellow!.pixel[0]).toBeGreaterThan(200);
  expect(yellow!.pixel[1]).toBeGreaterThan(200);
  for (const step of result.steps) expect(step.glError).toBe(0);
});

test('mask-bake-session R10 patched rectangles show where they were written and nowhere else, the minified picture follows, and a patch that cannot be made answers false', async ({ page }) => {
  const result = await page.evaluate(() => window.harness.liveTexturePatchFixture());
  expect(result.errorMessage).toBeUndefined();
  expect(result.before).toBe(false); // never drawn
  expect(result.wrongSize).toBe(false);
  expect(result.unknown).toBe(false);
  expect(result.ok).toBe(true);
  expect(result.corners.bottomLeft![0]).toBeGreaterThan(200);
  expect(result.corners.bottomRight![0]).toBeLessThan(40);
  expect(result.corners.topLeft![0]).toBeLessThan(40);
  expect(result.corners.topRight![0]).toBeLessThan(40);
  expect(result.glError).toBe(0);
});
