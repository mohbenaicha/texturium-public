import { expect, test, type Page } from '@playwright/test';
import { activeLayerIndexes, dragAcrossModel, enterSet, exitMode, generateSet, openHarness, paintStroke, RUN_TIMEOUT, snapshot, switchToLayerMode, toolbar, viewportCanvas } from './appModeSupport';

// Mode and cross-feature rows that only the real engine can show (mode tasks M8b3c). The Generate flow itself is in app.mode.spec.ts.
const NEUTRAL = 0.5;

// The one layer that is active on entry (mode R27) and its stored value after `edit` ran in the mode and the mode was left.
async function layerChangedBy(page: Page, edit: () => Promise<void>): Promise<{ layer: number; values: number[] }> {
  const active = await activeLayerIndexes(page);
  expect(active).toHaveLength(1);
  await edit();
  await exitMode(page);
  return { layer: active[0]!, values: (await snapshot(page)).sets[0]!.layerValues };
}

test('mode R12 R20 Ctrl + left drag in Layer mode changes only the active layer\'s stored value, and a left drag in Brush mode paints', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await generateSet(page, 'a mossy stone');

  await paintStroke(page); // R20: the left button paints in Brush mode
  await switchToLayerMode(page);
  const { layer, values } = await layerChangedBy(page, () => dragAcrossModel(page, { ctrl: true })); // R20: Ctrl + left drag adjusts weights in Layer mode

  expect(values[layer]).toBeGreaterThan(NEUTRAL);
  values.forEach((value, index) => {
    if (index !== layer) expect(value).toBeCloseTo(NEUTRAL, 5); // R12: no other layer's value moved
  });
  expect((await snapshot(page)).sets[0]!.brushTiles).toBeGreaterThan(0);
});

test('mode R20 a right-button drag orbits the camera and neither paints nor changes a weight', async ({ page }) => {
  test.setTimeout(240_000);
  await openHarness(page);
  await generateSet(page, 'a mossy stone');

  await dragAcrossModel(page, { button: 'right' });
  await exitMode(page);
  const set = (await snapshot(page)).sets[0]!;
  expect(set.brushTiles).toBe(0);
  set.layerValues.forEach((value) => expect(value).toBeCloseTo(NEUTRAL, 5));
});

test('mode R15 Ctrl+Z after Reset brings the values back', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await generateSet(page, 'a mossy stone');
  await switchToLayerMode(page);
  const [layer] = await activeLayerIndexes(page);

  await dragAcrossModel(page, { ctrl: true });
  await expect.poll(async () => (await snapshot(page)).sets[0]!.layerValues[layer!], { timeout: 15_000 }).toBeGreaterThan(NEUTRAL); // the autosave wrote the drag
  const dragged = (await snapshot(page)).sets[0]!.layerValues[layer!]!;

  await toolbar(page).getByRole('button', { name: 'Reset' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Reset active layers/ }).click();
  await expect.poll(async () => (await snapshot(page)).sets[0]!.layerValues[layer!], { timeout: 15_000 }).toBeCloseTo(NEUTRAL, 5); // Reset went back to the default

  await page.keyboard.press('Control+z');
  await exitMode(page); // Exit saves the engine state
  expect((await snapshot(page)).sets[0]!.layerValues[layer!]).toBeCloseTo(dragged, 5);
});

test('mode R30 R34 projects R4 an edit survives Exit at once and re-entering, and the stored values and tiles stay the same', async ({ page }) => {
  test.setTimeout(420_000);
  await openHarness(page);
  await generateSet(page, 'a mossy stone');
  await paintStroke(page);
  await switchToLayerMode(page);
  await dragAcrossModel(page, { ctrl: true });
  expect(await page.evaluate(() => window.probe!.editWrites())).toBe(0); // the 1.5 s autosave has not run: Exit is what saves the edits
  await exitMode(page);

  const saved = (await snapshot(page)).sets[0]!;
  expect(saved.brushTiles).toBeGreaterThan(0); // R30: the stroke was not lost
  expect(saved.layerValues.some((value) => Math.abs(value - NEUTRAL) > 1e-6)).toBe(true);

  await enterSet(page, 'a mossy stone');
  await exitMode(page);
  const reentered = (await snapshot(page)).sets[0]!;
  expect(reentered.layerValues).toEqual(saved.layerValues); // projects R4: the same values
  expect(reentered.tilesHash).toBe(saved.tilesHash); // and the same brush tiles
});

const bakeSet = async (page: Page, prompt: string): Promise<string> => {
  await page.getByRole('button', { name: 'Bake', exact: true }).click();
  await expect(toolbar(page)).toBeHidden({ timeout: RUN_TIMEOUT });
  const hash = (await snapshot(page)).sets.find((set) => set.prompt === prompt)!.bakeHash;
  expect(hash).not.toBeNull();
  return hash!;
};

test('projects R4 a set baked after re-entering gives the same file as the bake made in the session that edited it, and not the file of an unedited set', async ({ page }) => {
  test.setTimeout(420_000);
  await openHarness(page);
  await generateSet(page, 'edited stone');
  await paintStroke(page);
  await switchToLayerMode(page);
  await dragAcrossModel(page, { ctrl: true });
  const original = await bakeSet(page, 'edited stone'); // baked in the session that made the edits

  await enterSet(page, 'edited stone');
  const reentered = await bakeSet(page, 'edited stone'); // baked from what the store gave back
  expect(reentered).toBe(original);

  await generateSet(page, 'plain stone', false);
  const unedited = await bakeSet(page, 'plain stone'); // same atlas, no edits
  expect(unedited).not.toBe(original); // so the edits are really in the bake, and re-entering restored them to the graphics
});

// How many WebGL textures exist once the page has stopped creating or deleting them.
async function settledTextures(page: Page): Promise<number> {
  let last = -1;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await page.waitForTimeout(300);
    const now = await page.evaluate(() => window.liveTextures!());
    if (now === last) return now;
    last = now;
  }
  throw new Error('the number of WebGL textures never settled');
}

test('projects R11 entering a second set frees the first one\'s graphics and reads only the second one\'s image', async ({ page }) => {
  test.setTimeout(420_000);
  await openHarness(page);
  await generateSet(page, 'first stone');
  await exitMode(page);
  await generateSet(page, 'second stone', false);
  await exitMode(page);
  const ids = Object.fromEntries((await snapshot(page)).sets.map((set) => [set.prompt, set.id]));
  const imageOf = (prompt: string): string => `sets/${ids[prompt]}/returned.png`;
  const baseline = await settledTextures(page);

  await page.evaluate(() => window.probe!.clearBlobReads());
  await enterSet(page, 'first stone');
  const first = await settledTextures(page);
  expect(first).toBeGreaterThan(baseline); // the set's textures exist while it is open
  await exitMode(page);
  expect(await settledTextures(page)).toBe(baseline); // leaving the first set frees them

  await page.evaluate(() => window.probe!.clearBlobReads());
  await enterSet(page, 'second stone');
  const reads = await page.evaluate(() => window.probe!.blobReads());
  expect(reads).toContain(imageOf('second stone'));
  expect(reads).not.toContain(imageOf('first stone'));
  expect(await settledTextures(page)).toBe(first); // the same as one set, not two
});

test('viewport R17 in the mode the toolbar, layer badges and brush cursor show over the viewport, and Exit restores the model look', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  const box = async () => (await viewportCanvas(page).boundingBox())!;
  const centrePatch = async (): Promise<Buffer> => {
    const area = await box();
    await page.mouse.move(2, 2); // the cursor circle is only drawn over the canvas
    const clip = { x: area.x + area.width / 2 - 30, y: area.y + area.height / 2 - 30, width: 60, height: 60 };
    let last = await page.screenshot({ clip });
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await page.waitForTimeout(200); // until two shots in a row agree: the canvas has finished drawing
      const now = await page.screenshot({ clip });
      if (now.equals(last)) return now;
      last = now;
    }
    throw new Error('the canvas never settled');
  };

  await expect(page.getByTestId('status-bar')).toContainText('UV: from file'); // the model has loaded
  const before = await centrePatch();
  await generateSet(page, 'a mossy stone');
  await expect(page.locator('.layer-badges')).toBeVisible();
  const area = await box();
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
  await expect(page.getByTestId('brush-cursor').locator('circle[data-part="outer"]')).toBeVisible(); // drawn, not just in the page
  const inMode = await centrePatch();
  expect(inMode.equals(before)).toBe(false); // the live blend replaces the model look

  await exitMode(page);
  await expect(page.locator('.layer-badges')).toBeHidden();
  await expect(page.getByTestId('brush-cursor')).toBeHidden();
  expect((await centrePatch()).equals(before)).toBe(true); // Exit puts the model look back
});
