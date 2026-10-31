import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Not a requirement test: measures the brush on the real GPU and writes the numbers to research/review/brush-bench.json.
test('brush benchmark', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
  const result = await page.evaluate(() => window.harness.brushBench());
  writeFileSync('research/review/brush-bench.json', JSON.stringify(result, null, 1));
  expect(result.ok).toBe(true);
});
