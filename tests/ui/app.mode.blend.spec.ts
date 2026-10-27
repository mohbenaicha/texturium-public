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

test('mode R11 R12 R20 Ctrl + moving the mouse (no button) in Layer mode changes only the active layer\'s stored value, a left press there does nothing, and a left drag in Brush mode paints', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await generateSet(page, 'a mossy stone');

  await paintStroke(page); // R20: the left button paints in Brush mode
  await switchToLayerMode(page);
  const { layer, values } = await layerChangedBy(page, async () => {
    await dragAcrossModel(page); // R20, R25: a left drag in Layer mode changes nothing
    await dragAcrossModel(page, { ctrl: true }); // R11: Ctrl held + moving, no button, adjusts weights
  });

  expect(values[layer]).toBeGreaterThan(NEUTRAL);
  values.forEach((value, index) => {
    if (index !== layer) expect(value).toBeCloseTo(NEUTRAL, 5); // R12: no other layer's value moved
  });
  expect((await snapshot(page)).sets[0]!.brushTiles).toBeGreaterThan(0);
});

test('mode R6 the toolbar keeps all its controls in one row in both modes on a wide window', async ({ page }) => {
  test.setTimeout(240_000);
  await openHarness(page);
  await generateSet(page, 'a mossy stone');
  await page.setViewportSize({ width: 1920, height: 1000 }); // the harness opens at 1280 x 760
  const rows = (): Promise<number> =>
    toolbar(page).evaluate((element) => {
      const centres = Array.from(element.children).map((child) => child.getBoundingClientRect()).map((box) => box.top + box.height / 2);
      return Math.round((Math.max(...centres) - Math.min(...centres)) / 20) + 1; // the rows are 40+ px apart; one row's controls centre within a few px
    });
  const brushRows = await rows();
  await switchToLayerMode(page);
  const layerRows = await rows();
  expect({ brushRows, layerRows }).toEqual({ brushRows: 1, layerRows: 1 });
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

// The brightest channel value (0-255) in a patch of the page, read from a screenshot.
async function brightestInPatch(page: Page, clip: { x: number; y: number; width: number; height: number }): Promise<number> {
  const png = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(async (data) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let best = 0;
    for (let i = 0; i < pixels.length; i += 4) best = Math.max(best, pixels[i]!, pixels[i + 1]!, pixels[i + 2]!);
    return best;
  }, png);
}

test('mode R21 the brush circle is drawn on screen: the pixels around the pointer differ from the same area with the pointer away', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await generateSet(page, 'a mossy stone');
  const area = (await viewportCanvas(page).boundingBox())!;
  const centre = { x: area.x + area.width / 2, y: area.y + area.height / 3 };
  const clip = { x: centre.x - 80, y: centre.y - 80, width: 160, height: 160 }; // the 60 px default size is a circle of radius 60
  await page.mouse.move(2, 2);
  const away = await page.screenshot({ clip });
  await page.mouse.move(centre.x, centre.y);
  await expect(page.getByTestId('brush-cursor')).toBeVisible();
  await page.waitForTimeout(300);
  expect((await page.screenshot({ clip })).equals(away)).toBe(false);
});

test('engine R24 a stroke links no shader program per stamp and reads nothing back from the GPU until the release', async ({ page }) => {
  test.setTimeout(300_000);
  await page.addInitScript(() => {
    const counts = { links: 0, reads: 0 };
    (window as unknown as { gpuCounts: typeof counts }).gpuCounts = counts;
    const proto = WebGL2RenderingContext.prototype;
    const link = proto.linkProgram;
    proto.linkProgram = function (this: WebGL2RenderingContext, program: WebGLProgram) {
      counts.links += 1;
      link.call(this, program);
    };
    const read = proto.readPixels as (...args: unknown[]) => void;
    (proto as unknown as { readPixels: unknown }).readPixels = function (this: WebGL2RenderingContext, ...args: unknown[]) {
      counts.reads += 1;
      read.apply(this, args);
    };
  });
  await openHarness(page);
  await generateSet(page, 'a mossy stone');
  const area = (await viewportCanvas(page).boundingBox())!;
  const row = area.y + area.height / 3;
  const left = area.x + area.width / 2 - 150;
  const counts = (): Promise<{ links: number; reads: number }> => page.evaluate(() => ({ ...(window as unknown as { gpuCounts: { links: number; reads: number } }).gpuCounts }));
  await page.mouse.move(left, row);
  await page.mouse.down();
  await page.mouse.move(left + 20, row, { steps: 4 }); // the first stamps compile the stamp programs once
  const afterFirst = await counts();
  for (let pass = 0; pass < 2; pass += 1) {
    await page.mouse.move(left + 300, row + 20, { steps: 40 });
    await page.mouse.move(left, row - 20, { steps: 40 });
  }
  const beforeRelease = await counts();
  await page.mouse.up();
  expect(beforeRelease.links).toBeLessThanOrEqual(afterFirst.links + 4); // 160 more samples and dozens of stamps (the old code linked two programs per stamp: about 270)
  expect(beforeRelease.reads).toBe(afterFirst.reads); // no tile was read back while painting
});

test('mode R10 the picture changes while the button is still down, not only after the release', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await generateSet(page, 'a mossy stone');
  const area = (await viewportCanvas(page).boundingBox())!;
  const row = area.y + area.height / 3;
  const left = area.x + area.width / 2 - 120;
  await page.keyboard.press('s'); // Remove
  await page.mouse.move(2, 2);
  await page.waitForTimeout(500);
  const clip = { x: left - 40, y: row - 100, width: 400, height: 200 };
  const before = await page.screenshot({ clip });
  await page.mouse.move(left, row);
  await page.mouse.down();
  for (let pass = 0; pass < 3; pass += 1) {
    await page.mouse.move(left + 240, row + 20, { steps: 15 });
    await page.mouse.move(left, row - 20, { steps: 15 });
  }
  await page.mouse.move(left + 240, row + 20, { steps: 15 }); // still down
  await page.mouse.move(2, 2); // the circle is out of the patch, so only the blend can differ
  await page.waitForTimeout(300);
  const during = await page.screenshot({ clip });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const after = await page.screenshot({ clip });
  expect(during.equals(before)).toBe(false);
  expect(during.equals(after)).toBe(true); // what shows while painting is already everything the stroke did
});

test('mode R23 R24 moving the mouse with Shift (size) or Alt (strength, softness) held and no button down changes the painted circles and the number, and a plain move does not', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await generateSet(page, 'a mossy stone');
  const area = (await viewportCanvas(page).boundingBox())!;
  const start = { x: area.x + area.width / 3, y: area.y + area.height / 3 };
  const radius = async (part: 'outer' | 'inner'): Promise<number> =>
    Number(await page.locator(`[data-testid="brush-cursor"] [data-part="${part}"]`).getAttribute('r'));
  const strengthNumber = async (): Promise<string> => (await page.getByTestId('brush-cursor').textContent())?.trim() ?? '';
  const slide = async (key: 'Shift' | 'Alt', dx: number, dy: number): Promise<void> => {
    await page.mouse.move(start.x, start.y);
    await page.keyboard.down(key);
    for (let step = 1; step <= 20; step += 1) await page.mouse.move(start.x + (dx * step) / 20, start.y + (dy * step) / 20);
    await page.keyboard.up(key);
  };
  await page.mouse.move(start.x, start.y);
  await expect(page.getByTestId('brush-cursor')).toBeVisible();
  const before = { outer: await radius('outer'), inner: await radius('inner'), strength: await strengthNumber() };
  await page.mouse.move(start.x + 80, start.y + 30); // a plain move only moves the circle
  expect(await radius('outer')).toBeCloseTo(before.outer, 3);
  await slide('Shift', 60, 0);
  const grown = await radius('outer');
  expect(grown).toBeGreaterThan(before.outer + 20);
  expect(Number.isInteger(Number((await page.getByText(/ px$/).first().textContent())?.replace(' px', '')))).toBe(true);
  await slide('Alt', 60, 0); // horizontal: softness
  expect(await radius('inner')).not.toBe(before.inner * (grown / before.outer));
  await slide('Alt', 0, -60); // vertical up: strength
  expect(await strengthNumber()).not.toBe(before.strength);
  expect(await radius('outer')).toBeCloseTo(grown, 3); // Alt never changes the size
});

test('mode R24 one Alt hold reaches both settings by direction, and a crooked line only moves the setting it is mostly along', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await generateSet(page, 'a mossy stone');
  const area = (await viewportCanvas(page).boundingBox())!;
  const start = { x: area.x + area.width / 3, y: area.y + area.height / 3 };
  const softness = async (): Promise<number> => Number((await page.getByRole('slider', { name: 'Softness' }).inputValue()));
  const strength = async (): Promise<number> => Number((await page.getByRole('slider', { name: 'Strength' }).inputValue()));
  const walk = async (dx: number, dy: number): Promise<void> => {
    for (let step = 1; step <= 20; step += 1) await page.mouse.move(pen.x + (dx * step) / 20, pen.y + (dy * step) / 20);
    pen.x += dx;
    pen.y += dy;
  };
  const pen = { ...start };
  const before = { softness: await softness(), strength: await strength() };
  await page.mouse.move(pen.x, pen.y);
  await page.keyboard.down('Alt');
  await walk(80, 14); // mostly left/right, a little up
  const afterSide = { softness: await softness(), strength: await strength() };
  expect(afterSide.softness).not.toBeCloseTo(before.softness, 3);
  expect(afterSide.strength).toBeCloseTo(before.strength, 3); // the crooked part did not touch strength
  await walk(10, -80); // without letting go of Alt: mostly up
  const afterUp = { softness: await softness(), strength: await strength() };
  await page.keyboard.up('Alt');
  expect(afterUp.strength).toBeGreaterThan(afterSide.strength);
  expect(Math.abs(afterUp.softness - afterSide.softness)).toBeLessThan(3); // percent: the sideways wobble of the vertical stretch moved at most a hair
});

test('mode R16 the layer flash is a light, slow tint: the model texture stays visible and the picture never jumps to white or black', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page, '?image=colour');
  await generateSet(page, 'a rainbow stone');
  const area = (await viewportCanvas(page).boundingBox())!;
  const patch = { x: area.x + area.width / 2 - 60, y: area.y + area.height / 3 - 60, width: 120, height: 120 };
  await page.mouse.move(2, 2);
  await page.waitForTimeout(800);
  const meanAbsDiff = async (a: Buffer, b: Buffer): Promise<{ diff: number; dark: number }> =>
    page.evaluate(
      async ([first, second]) => {
        const read = async (data: string): Promise<Uint8ClampedArray> => {
          const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
          const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
          context.drawImage(bitmap, 0, 0);
          return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
        };
        const [x, y] = [await read(first!), await read(second!)];
        let total = 0;
        let dark = 0;
        for (let i = 0; i < x.length; i += 4) {
          total += Math.abs(x[i]! - y[i]!) + Math.abs(x[i + 1]! - y[i + 1]!) + Math.abs(x[i + 2]! - y[i + 2]!);
          if (Math.max(y[i]!, y[i + 1]!, y[i + 2]!) < 30) dark += 1;
        }
        return { diff: total / (x.length / 4) / 3, dark: dark / (x.length / 4) };
      },
      [a.toString('base64'), b.toString('base64')],
    );
  const calm = await page.screenshot({ clip: patch });
  await page.keyboard.press('1');
  let mostChanged = 0;
  let mostDark = 0;
  const calmDark = (await meanAbsDiff(calm, calm)).dark; // dark pixels the unflashed picture already has (the model edge)
  for (let shot = 0; shot < 12; shot += 1) {
    const { diff, dark } = await meanAbsDiff(calm, await page.screenshot({ clip: patch }));
    mostChanged = Math.max(mostChanged, diff);
    mostDark = Math.max(mostDark, dark);
    await page.waitForTimeout(150);
  }
  expect(mostChanged).toBeGreaterThan(3); // the tint is seen
  expect(mostChanged).toBeLessThan(60); // and the texture is not replaced
  expect(mostDark).toBeLessThan(calmDark + 0.02); // nothing goes black
});

test('engine R13 a model without normals shows its blended colours in the live view, not black', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page, '?image=colour'); // the harness sphere has UVs and no normals
  await generateSet(page, 'a rainbow stone');
  await page.mouse.move(2, 2);
  await page.waitForTimeout(1500);
  const area = (await viewportCanvas(page).boundingBox())!;
  const patch = { x: area.x + area.width / 2 - 15, y: area.y + area.height / 3 - 15, width: 30, height: 30 }; // on the sphere, above the toolbar
  expect(await brightestInPatch(page, patch)).toBeGreaterThan(60);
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

  await expect(page.getByTestId('viewport-stats')).toContainText('Triangles'); // the model has loaded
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
