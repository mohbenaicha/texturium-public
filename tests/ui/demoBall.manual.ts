import { statSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { PASSWORD, RUN_TIMEOUT, toolbar, viewportCanvas } from './appModeSupport';

// Builds the bundled "Tutorial ball" (app/tutorial R2, R3): `npx playwright test -c playwright.manual.config.ts demoBall`.
const SHOTS = process.env.DEMO_SHOTS;
const shot = async (page: Page, name: string): Promise<void> => {
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

test('build the tutorial ball', async ({ page }) => {
  page.setDefaultTimeout(30_000); // a missing control should fail the build, not hang it
  await page.setViewportSize({ width: 1500, height: 950 });
  await page.goto('/tests/ui/demoBall.html');
  await page.waitForFunction(() => (window as { appStarted?: boolean }).appStarted === true);

  // The albedo set from the Simple tab's Default setup.
  await page.getByRole('button', { name: 'Custom setup', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await page.getByRole('textbox', { name: 'Prompt' }).fill('Colours made for the tour');
  const generate = page.getByRole('button', { name: 'Generate (custom)' });
  await expect(generate).toBeEnabled();
  await shot(page, '1-setup');
  await generate.click();
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(toolbar(page)).toBeVisible({ timeout: RUN_TIMEOUT });
  await page.waitForTimeout(1500);
  await shot(page, '2-set');

  // A brush edit, so the blend is not only what the cameras gave: the front layer pulled across towards the right.
  const middle = (await viewportCanvas(page).boundingBox())!;
  const drag = async (fromX: number, toX: number, y: number): Promise<void> => {
    await page.mouse.move(middle.x + middle.width * fromX, middle.y + middle.height * y);
    await page.mouse.down();
    await page.mouse.move(middle.x + middle.width * toX, middle.y + middle.height * y, { steps: 20 });
    await page.mouse.up();
  };
  await drag(0.46, 0.64, 0.46);
  await drag(0.46, 0.64, 0.52);
  await page.waitForTimeout(500);
  await shot(page, '3-brushed');
  await bake(page);
  await shot(page, '4-baked');

  // The mask set, from the same run the app makes.
  await page.evaluate(() => Object.assign((window as unknown as BuilderWindow).builder, { stage: 'masks', calls: 0 }));
  await page.getByRole('radio', { name: 'Metal-Roughness' }).click();
  await page.getByRole('button', { name: /^Generate/ }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click(); // no download: the base materials are matched by keyword
  await expect(toolbar(page)).toBeVisible({ timeout: RUN_TIMEOUT });
  await page.waitForTimeout(1500);
  await shot(page, '5-masks');
  await bake(page);
  await page.waitForTimeout(1500);
  await shot(page, '6-masks-baked');

  // The normal map, from a made height picture.
  await page.evaluate(() => Object.assign((window as unknown as BuilderWindow).builder, { stage: 'normal', calls: 0 }));
  await page.getByRole('radio', { name: 'Normal' }).click();
  await page.waitForTimeout(500);
  await shot(page, '7-normal-fields');
  await page.getByRole('button', { name: /^Generate/ }).first().click();
  await expect(page.getByText('In use', { exact: true })).toBeVisible({ timeout: RUN_TIMEOUT });
  await shot(page, '8-normal');

  // Left on the Albedo channel and out of custom mode (the setup plan stays stored, R8), then written out the way a person would.
  await page.getByRole('radio', { name: 'Albedo' }).click();
  await page.getByRole('button', { name: 'Exit custom setup' }).click();
  await page.waitForTimeout(3000); // the panel's draft is saved
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export project' }).click()]);
  await download.saveAs(DEMO_ZIP);
  expect(statSync(DEMO_ZIP).size).toBeLessThanOrEqual(3 * 1024 * 1024); // infrastructure.md
});

const DEMO_ZIP = 'src/app/data/demo-project/Tutorial-ball.zip';

type BuilderWindow = { builder: { stage: string; calls: number } };

// Bake saves the picture, applies it and leaves the set.
async function bake(page: Page): Promise<void> {
  await toolbar(page).getByRole('button', { name: /^Bake( masks)?$/ }).click();
  await expect(toolbar(page)).toBeHidden({ timeout: RUN_TIMEOUT });
}
