import { expect, test } from '@playwright/test';

const MODELS = ['T-skarrik-21k.glb', 'kroot_elder_1model.glb'] as const;
const SIZE = 1024;

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

for (const model of MODELS) {
  test(`R26 ${model}: a layer drag changes the baked output but not the covered share`, async ({ page }) => {
    test.setTimeout(240_000);
    const result = await page.evaluate(([name, size]) => window.harness.bakeFixture(name as string, 8, size as number), [model, SIZE]);
    expect(result.ok).toBe(true);
    expect(result.hashAfterEdit).not.toBe(result.hashFirst);
    expect(result.coveredPctAfterEdit).toBe(result.coveredPct);
  });

  test(`R27 ${model}: after a global reset the bake hash equals the default hash`, async ({ page }) => {
    test.setTimeout(240_000);
    const result = await page.evaluate(([name, size]) => window.harness.bakeFixture(name as string, 8, size as number), [model, SIZE]);
    expect(result.ok).toBe(true);
    expect(result.hashAfterEdit).not.toBe(result.hashFirst);
    expect(result.hashAfterReset).toBe(result.hashFirst);
  });

  test(`R28 ${model}: a drag value rounded to 1e-4 bakes the same as the stored value`, async ({ page }) => {
    test.setTimeout(240_000);
    const result = await page.evaluate(([name, size]) => window.harness.bakeFixture(name as string, 8, size as number), [model, SIZE]);
    expect(result.ok).toBe(true);
    expect(result.hashAfterRoundedEdit).toBe(result.hashAfterEdit);
  });

  test(`R43 ${model}: the overlap table is symmetric, empty for opposite layers and leaves the ledger as it was`, async ({ page }) => {
    test.setTimeout(240_000);
    const result = await page.evaluate(([name, size]) => window.harness.overlapFixture(name as string, 8, size as number), [model, SIZE]);
    expect(result.ok).toBe(true);
    const area = result.area!;
    const meanG = result.meanG!;
    expect(result.symmetric).toBe(true);
    for (const [a, b] of [[0, 2], [1, 3], [4, 5]] as const) expect(area[a]![b]).toBe(0); // opposite layers share no texel inside 75 degrees
    expect(area[0]![1]).toBeGreaterThan(0); // Front and Right overlap
    for (let i = 0; i < 6; i += 1) {
      expect(area[i]![i]).toBeGreaterThan(0);
      for (let j = 0; j < 6; j += 1) {
        expect(area[i]![i]).toBeGreaterThanOrEqual(area[i]![j]!);
        if (area[i]![j]! > 0) {
          expect(meanG[i]![j]).toBeGreaterThan(0);
          expect(meanG[i]![j]).toBeLessThanOrEqual(1);
        }
      }
    }
    expect(result.ledgerAfter).toEqual(result.ledgerBefore);
  });

  test(`R43 ${model}: a full-strength equalize moves the values, changes the bake and keeps the covered share`, async ({ page }) => {
    test.setTimeout(240_000);
    const result = await page.evaluate(([name, size]) => window.harness.overlapFixture(name as string, 8, size as number), [model, SIZE]);
    expect(result.ok).toBe(true);
    expect(result.equalizedValues).toHaveLength(6);
    for (const v of result.equalizedValues!) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(result.equalizedValues!.some((v) => Math.abs(v - 0.5) > 1e-3)).toBe(true);
    expect(result.hashEqualized).not.toBe(result.hashDefault);
    expect(result.coveredPctEqualized).toBe(result.coveredPctDefault);
  });
}
