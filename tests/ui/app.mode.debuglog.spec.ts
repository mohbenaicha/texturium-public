import { expect, test, type Locator, type Page } from '@playwright/test';
import { generateSet, openHarness, pressGenerate, RUN_TIMEOUT, toolbar } from './appModeSupport';

// The Debug tab (generate R23 to R28) and the browser-style tabs (viewport-layout R32) in the real app on the real GPU.
const debugTab = (page: Page): Locator => page.getByRole('tab', { name: 'Debug' });
const generateTab = (page: Page): Locator => page.getByRole('tab', { name: 'Generate', exact: true });
const runLog = (page: Page): Locator => page.getByRole('tabpanel', { name: 'Run log' });
const longSide = (picture: Locator): Promise<number> => picture.evaluate((element) => {
  const img = element as HTMLImageElement;
  return Math.max(img.naturalWidth, img.naturalHeight);
});

test('generate R23 R24 R25 R27 R28 a running Generate has a row with its atlas and enhanced prompt, the step list links to it, nothing is drawn over the viewport, and Cancel makes it a Cancelled row that can be deleted', async ({ page }) => {
  test.setTimeout(240_000);
  await openHarness(page, '?fault=stall');
  await pressGenerate(page, 'a mossy stone');
  const cancel = page.getByRole('button', { name: 'Cancel (may still be billed)' });
  await expect(cancel).toBeVisible({ timeout: RUN_TIMEOUT });
  await expect(page.locator('.atlas-preview')).toHaveCount(0); // R28
  await expect(page.locator('.enhanced-prompt')).toHaveCount(0);

  await page.getByRole('button', { name: 'View log' }).click(); // R27
  await expect(debugTab(page)).toHaveAttribute('aria-selected', 'true');
  const row = page.getByRole('button', { name: /Running/ });
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  await expect(runLog(page).getByText('enhanced: a mossy stone')).toBeVisible();
  const atlas = runLog(page).getByRole('img', { name: 'Atlas sent to the model' });
  await expect(atlas).toBeVisible();
  await expect.poll(() => longSide(atlas)).toBeGreaterThan(0);
  expect(await longSide(atlas)).toBeLessThanOrEqual(2048); // R24
  await expect(runLog(page).getByRole('img', { name: 'Generated image' })).toHaveCount(0);
  await expect(runLog(page).getByRole('button', { name: 'Delete log row' })).toBeDisabled(); // R26

  await generateTab(page).click();
  await cancel.click();
  await expect(cancel).toBeHidden();
  await debugTab(page).click();
  await expect(page.getByRole('button', { name: /Cancelled/ })).toBeVisible(); // R25
  await runLog(page).getByRole('button', { name: 'Delete log row' }).click(); // R26
  await expect(runLog(page).getByText('No generations for this project yet.')).toBeVisible();
});

test('generate R24 R26 R28 a finished run leaves a Done row with the prompt, the enhanced prompt, the atlas and a 1K image; two runs give two rows and each can be deleted', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await generateSet(page, 'first stone');
  await expect(page.getByRole('button', { name: 'Enhanced prompt' })).toHaveCount(0); // R28
  await debugTab(page).click();
  await expect(page.getByRole('button', { name: /Done/ })).toHaveAttribute('aria-expanded', 'false'); // R24: collapsed
  await page.getByRole('button', { name: /Done/ }).click();
  await expect(runLog(page).getByText('first stone', { exact: true })).toBeVisible();
  await expect(runLog(page).getByText('enhanced: first stone')).toBeVisible();
  const image = runLog(page).getByRole('img', { name: 'Generated image' });
  await expect(image).toBeVisible();
  await expect.poll(() => longSide(image)).toBeGreaterThan(0);
  expect(await longSide(image)).toBeLessThanOrEqual(1024);

  await generateTab(page).click();
  await page.getByRole('button', { name: 'Exit', exact: true }).click();
  await expect(toolbar(page)).toBeHidden();
  await generateSet(page, 'second stone', false);
  await debugTab(page).click();
  const rows = runLog(page).getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Done'); // newest first
  await rows.first().getByRole('button', { name: 'Delete log row' }).click();
  await expect(rows).toHaveCount(1);
  await expect(runLog(page).getByText('enhanced: first stone')).toBeVisible(); // the older row is still the one that was opened
});

test('generate R23 R25 R27 a failed run puts the Generate tab forward, its row shows the error, and Retry continues the same row', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page, '?fault=generate-once');
  await pressGenerate(page, 'a mossy stone');
  await expect(page.getByRole('alert').filter({ hasText: 'The fake image model failed.' })).toBeVisible({ timeout: RUN_TIMEOUT });
  await expect(generateTab(page)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: 'View log' })).toHaveCount(2); // the Enhancing prompt item and the failed one

  await page.getByRole('button', { name: 'View log' }).last().click();
  await expect(debugTab(page)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: /Failed/ })).toHaveAttribute('aria-expanded', 'true');
  await expect(runLog(page).getByRole('alert')).toContainText('The fake image model failed.');
  await expect(runLog(page).getByRole('img', { name: 'Generated image' })).toHaveCount(0);

  await generateTab(page).click();
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(toolbar(page)).toBeVisible({ timeout: RUN_TIMEOUT });
  await debugTab(page).click();
  await expect(runLog(page).getByRole('listitem')).toHaveCount(1); // R25: the same row, not a second one
  await expect(page.getByRole('button', { name: /Done/ })).toBeVisible();
});

// viewport-layout R32: the colours and boxes of one tab strip, and three pixels read from a screenshot of it.
async function readStrip(page: Page, strip: Locator, surface: string) {
  // The tab fill eases in (a transition), so read it once it has settled.
  await expect
    .poll(() => strip.evaluate((element, selector) => getComputedStyle(element.querySelector('[role=tab][aria-selected=true]')!).backgroundColor === getComputedStyle(document.querySelector(selector)!).backgroundColor, surface))
    .toBe(true);
  const facts = await strip.evaluate((element, surfaceSelector) => {
    const selected = element.querySelector<HTMLElement>('[role=tab][aria-selected=true]')!;
    const other = element.querySelector<HTMLElement>('[role=tab][aria-selected=false]:not([data-compact])');
    const box = (node: Element) => {
      const rect = node.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    };
    const compact = element.querySelector<HTMLElement>('[role=tab][data-compact]');
    return {
      strip: box(element),
      selected: box(selected),
      compact: compact === null ? null : box(compact),
      surfaceColor: getComputedStyle(document.querySelector(surfaceSelector)!).backgroundColor,
      stripColor: getComputedStyle(element).backgroundColor,
      selectedColor: getComputedStyle(selected).backgroundColor,
      otherColor: other === null ? null : getComputedStyle(other).backgroundColor,
      flare: { image: getComputedStyle(selected, '::before').backgroundImage, width: getComputedStyle(selected, '::before').width },
      overflow: element.scrollWidth - element.clientWidth,
    };
  }, surface);
  const shot = (await page.screenshot({ clip: { x: facts.strip.x, y: facts.strip.y, width: facts.strip.width, height: facts.strip.height } })).toString('base64');
  const flareBox = { x: facts.selected.x - 10 - facts.strip.x, y: facts.selected.y + facts.selected.height - 10 - facts.strip.y };
  // the band beside the strip's first tab, the inside of the left flare's curve (the band shows through) and the corner of the flare box next to the tab (panel colour)
  const points: [number, number][] = [[2, 2], [flareBox.x + 2, flareBox.y + 2], [flareBox.x + 8, flareBox.y + 8]];
  const pixels = await page.evaluate(
    async ({ data, points }: { data: string; points: [number, number][] }) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      return points.map(([x, y]) => [...context.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3)]);
    },
    { data: shot, points },
  );
  return { facts, pixels };
}

const rgb = (css: string): number[] => (css.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
const closeTo = (actual: number[], expected: number[]): boolean => actual.every((value, index) => Math.abs(value - (expected[index] ?? -999)) <= 3);

async function expectBrowserTabs(page: Page, strip: Locator, surface: string, panel: Locator): Promise<void> {
  const { facts, pixels } = await readStrip(page, strip, surface);
  expect(facts.selectedColor).toBe(facts.surfaceColor); // the chosen tab is the panel's colour
  expect(facts.otherColor === null || facts.otherColor === 'rgba(0, 0, 0, 0)').toBe(true); // the others let the band show
  expect(facts.selectedColor).not.toBe(facts.stripColor);
  expect(Math.abs(facts.selected.y + facts.selected.height - (facts.strip.y + facts.strip.height))).toBeLessThanOrEqual(1); // sits on the strip's bottom edge
  const panelTop = (await panel.boundingBox())!.y;
  expect(Math.abs(panelTop - (facts.strip.y + facts.strip.height))).toBeLessThanOrEqual(1); // no gap to the panel
  expect(facts.flare.image).toContain('radial-gradient');
  expect(facts.flare.width).toBe('10px');
  expect(facts.overflow).toBeLessThanOrEqual(0);
  expect(closeTo(pixels[0]!, rgb(facts.stripColor))).toBe(true);
  expect(closeTo(pixels[1]!, rgb(facts.stripColor))).toBe(true); // transparent outside the curve: the band shows through
  expect(closeTo(pixels[2]!, rgb(facts.surfaceColor))).toBe(true); // the flare is the panel's colour next to the tab
  if (facts.compact !== null) {
    expect(facts.compact.width).toBeGreaterThanOrEqual(28);
    expect(Math.abs(facts.compact.width - facts.compact.height)).toBeLessThanOrEqual(12); // the Debug tab is an icon-sized square
  }
}

test('viewport-layout R32 the Materials, UV, Projections tabs and the Generate, Debug tabs look like browser tabs and still fit at the narrowest panel widths', async ({ page }) => {
  test.setTimeout(240_000);
  await openHarness(page);
  const left = page.getByRole('tablist', { name: 'Left panel' });
  const right = page.getByRole('tablist', { name: 'Generate panel' });
  await expectBrowserTabs(page, left, '.left-panel', page.locator('.left-panel__body'));
  await expectBrowserTabs(page, right, '.right-panel', page.getByRole('tabpanel', { name: 'Generate fields' }));
  await debugTab(page).click();
  await expectBrowserTabs(page, right, '.right-panel', runLog(page));

  const unselected = left.getByRole('tab', { selected: false }).first();
  await unselected.hover();
  await expect.poll(() => unselected.evaluate((tab) => getComputedStyle(tab).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)'); // the hover fill eases in

  await page.getByRole('separator', { name: 'Resize left panel' }).focus();
  for (let step = 0; step < 30; step += 1) await page.keyboard.press('ArrowLeft');
  await page.getByRole('separator', { name: 'Resize right panel' }).focus();
  for (let step = 0; step < 30; step += 1) await page.keyboard.press('ArrowRight');
  for (const strip of [left, right]) expect(await strip.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
});
