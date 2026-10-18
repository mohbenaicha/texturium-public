import { expect, test } from '@playwright/test';

interface OpfsHarness {
  caseNames: string[];
  runCase: (name: string) => Promise<string | null>;
  runQuotaFailure: () => Promise<{ code: string | null; previousIntact: boolean; nextWriteWorks: boolean }>;
}
declare global {
  interface Window {
    opfsHarness: OpfsHarness;
  }
}

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/projects/storage/opfsBlobStore.html');
  await page.waitForFunction(() => window.opfsHarness !== undefined);
});

test.describe('OPFS BlobStore: shared contract in real Chromium', () => {
  test('R1 the browser store runs every shared contract case', async ({ page }) => {
    const names = await page.evaluate(() => window.opfsHarness.caseNames);
    expect(names.length).toBeGreaterThan(5);
    for (const name of names) {
      const problem = await page.evaluate((caseName) => window.opfsHarness.runCase(caseName), name);
      expect(problem, name).toBeNull();
    }
  });
});

test.describe('OPFS BlobStore: failing writes', () => {
  test('R1 a write the disk refuses reports quota-exceeded, keeps the previous blob and leaves later writes working', async ({ page }) => {
    const outcome = await page.evaluate(() => window.opfsHarness.runQuotaFailure());
    expect(outcome).toEqual({ code: 'quota-exceeded', previousIntact: true, nextWriteWorks: true });
  });
});
