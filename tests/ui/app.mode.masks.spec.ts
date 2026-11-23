import { expect, test, type Page } from '@playwright/test';
import { activeLayerIndexes, dragAcrossModel, enterSet, exitMode, openHarness, RUN_TIMEOUT, snapshot, switchToLayerMode, toolbar, viewportCanvas } from './appModeSupport';

// Mask sets in the real app: a mask set made by the app's own mask run (seed=mask) is entered from the Projections tab, and a weight (Ctrl + move in Layer mode, mask-mode R6) changes
// the active layer's stored value, the first time and after leaving and entering again (mask-mode R1).
const NEUTRAL = 0.5;
const PROMPT = 'a banded sphere';
const QUERY = `?seed=mask${process.env['MASK_MODEL'] === undefined ? '' : `&model=fixture:${process.env['MASK_MODEL']}`}`; // MASK_MODEL=kroot_elder_1model.glb tries a real model instead of the sphere
const maskValues = async (page: Page): Promise<number[]> => (await snapshot(page)).sets.find((set) => set.prompt === PROMPT)!.layerValues; // the seeded albedo set is in the list too

test('mask-mode R1 R6 a mask set enters from the Projections tab and a Ctrl drag changes the active layer value, also after Exit and a second Enter', async ({ page }) => {
  test.setTimeout(420_000);
  await openHarness(page, QUERY);
  await enterSet(page, PROMPT);
  const first = await activeLayerIndexes(page);
  expect(first).toHaveLength(1);
  await switchToLayerMode(page);
  await dragAcrossModel(page, { ctrl: true });
  await exitMode(page);
  const afterFirst = await maskValues(page);
  expect(Math.abs(afterFirst[first[0]!]! - NEUTRAL)).toBeGreaterThan(1e-6); // the weight changed

  await enterSet(page, PROMPT); // enter again
  const second = await activeLayerIndexes(page);
  expect(second).toHaveLength(1);
  await switchToLayerMode(page);
  await dragAcrossModel(page, { ctrl: true, dx: -100 });
  await exitMode(page);
  const afterSecond = await maskValues(page);
  expect(afterSecond[second[0]!]).not.toBeCloseTo(afterFirst[second[0]!]!, 6); // and changed again on the second entry
});

test('mask-mode R1 R6 R13 R16 after Bake masks the set enters again and a Ctrl drag still changes the active layer value', async ({ page }) => {
  test.setTimeout(420_000);
  await openHarness(page, QUERY);
  await enterSet(page, PROMPT);
  await toolbar(page).getByRole('button', { name: 'Bake masks' }).click();
  await expect(toolbar(page)).toBeHidden({ timeout: RUN_TIMEOUT });
  const before = await maskValues(page);

  await enterSet(page, PROMPT); // enter again, with a masks record in the project
  const active = await activeLayerIndexes(page);
  expect(active).toHaveLength(1);
  await switchToLayerMode(page);
  const shotBefore = await viewportCanvas(page).screenshot();
  await dragAcrossModel(page, { ctrl: true, dx: 300 });
  await page.waitForTimeout(500); // the preview redraws after the move
  const shotAfter = await viewportCanvas(page).screenshot();
  expect(shotAfter.equals(shotBefore)).toBe(false); // the weight change shows on the model
  await exitMode(page);
  const after = await maskValues(page);
  expect(Math.abs(after[active[0]!]! - before[active[0]!]!)).toBeGreaterThan(1e-6);
});
