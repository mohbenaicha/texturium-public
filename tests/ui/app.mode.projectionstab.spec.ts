import { expect, test } from '@playwright/test';
import { generateSet, openHarness } from './appModeSupport';

test('mode R4 R19 R36 R37 the Projections tab is a card grid, a click switches a layer, and a weight picture shows over a card only while it is hovered', async ({ page }) => {
  test.setTimeout(300_000);
  await openHarness(page);
  await generateSet(page, 'a mossy stone');

  const cards = page.locator('.projections-tab__grid .layer-card');
  await expect(cards).toHaveCount(6);
  await expect(page.locator('.layer-row, [role="meter"]')).toHaveCount(0);
  const boxes = await cards.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().x));
  expect(new Set(boxes.map((x) => Math.round(x))).size).toBe(2); // two columns

  await expect(page.locator('canvas.layer-card__weights')).toHaveCount(0); // nothing is computed until a card is hovered
  const front = cards.first();
  const wasActive = await front.getAttribute('aria-pressed');
  await front.hover();
  const weights = front.locator('canvas.layer-card__weights');
  await expect(weights).toBeVisible();
  const grey = await weights.evaluate((node) => {
    const canvas = node as HTMLCanvasElement;
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    let max = 0;
    let colourful = false;
    for (let i = 0; i < data.length; i += 4) {
      max = Math.max(max, data[i]!);
      if (data[i] !== data[i + 1] || data[i] !== data[i + 2]) colourful = true;
    }
    return { max, colourful, width: canvas.width };
  });
  expect(grey).toMatchObject({ colourful: false, width: 192 });
  await page.screenshot({ path: 'test-results/projections-tab-hover.png' });

  await page.mouse.move(0, 0);
  await expect(page.locator('canvas.layer-card__weights')).toHaveCount(0);

  await front.click();
  await expect(front).toHaveAttribute('aria-pressed', wasActive === 'true' ? 'false' : 'true');
});
