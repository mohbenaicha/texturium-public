import { expect, test, type Page } from '@playwright/test';

interface HandleHarness {
  ready: Promise<boolean>;
  canvasRect: () => { left: number; top: number; width: number; height: number };
  pick: (x: number, y: number) => { point: number[]; normal: number[] } | null;
  worldRadiusAt: (sizePx: number) => number;
  pixelsAt: (radius: number) => number;
  centre: () => number[];
  setProjectionMaterial: (hex: number | null) => void;
  setShadingMode: (mode: 'lit' | 'albedo') => void;
  flash: (hex: number) => Promise<number[][]>;
  thumbnail: () => Promise<{ type: string; width: number; height: number; differing: number }>;
  cameraChanges: () => number;
}
declare global {
  interface Window {
    handleHarness: HandleHarness;
  }
}

const WHITE = [255, 255, 255, 255];
const RED = [255, 0, 0, 255];

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/ui/viewport.handle.html');
  await page.waitForFunction(() => window.handleHarness !== undefined);
  expect(await page.evaluate(() => window.handleHarness.ready)).toBe(true);
});

const middle = async (page: Page): Promise<{ x: number; y: number }> => {
  const rect = await page.evaluate(() => window.handleHarness.canvasRect());
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
};

test.describe('viewport handle (R17 support)', () => {
  test('R17 picking the middle of the view returns the point on the model and a normal facing the viewer; picking empty space returns nothing', async ({ page }) => {
    const { x, y } = await middle(page);
    const hit = await page.evaluate(([px, py]) => window.handleHarness.pick(px!, py!), [x, y]);
    expect(hit).not.toBeNull();
    expect(Math.abs(hit!.point[0]!)).toBeLessThan(0.1);
    expect(Math.abs(hit!.point[2]!)).toBeLessThan(0.1);
    expect(hit!.normal[2]).toBeGreaterThan(0.9);
    expect(await page.evaluate(() => window.handleHarness.pick(2, 2))).toBeNull();
  });

  test('R17 the size in pixels and in world units are inverse, and zooming in makes the same pixels a smaller world size', async ({ page }) => {
    const radius = await page.evaluate(() => window.handleHarness.worldRadiusAt(60));
    expect(radius).toBeGreaterThan(0);
    const back = await page.evaluate((r) => window.handleHarness.pixelsAt(r), radius);
    expect(Math.abs(back - 60) / 60).toBeLessThan(0.01);
    const { x, y } = await middle(page);
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, -600);
    await expect.poll(() => page.evaluate(() => window.handleHarness.worldRadiusAt(60))).toBeLessThan(radius * 0.9);
  });

  test('R17 a projection material replaces the look of the model, ignores shading modes, and clearing it brings the look back', async ({ page }) => {
    expect(await page.evaluate(() => window.handleHarness.centre())).toEqual(WHITE);
    await page.evaluate(() => window.handleHarness.setProjectionMaterial(0xff0000));
    expect(await page.evaluate(() => window.handleHarness.centre())).toEqual(RED);
    await page.evaluate(() => window.handleHarness.setShadingMode('albedo'));
    expect(await page.evaluate(() => window.handleHarness.centre())).toEqual(RED);
    await page.evaluate(() => window.handleHarness.setProjectionMaterial(null));
    expect(await page.evaluate(() => window.handleHarness.centre())).toEqual(WHITE);
  });

  test('R16 a flash fades the tint in and out three times over the look, in small steps, and ends on the normal look', async ({ page }) => {
    const centres = await page.evaluate(() => window.handleHarness.flash(0x0000ff));
    const reds = centres.map((pixel) => pixel[0]!); // white is 255, the blue tint pulls red toward 0
    let dips = 0;
    for (let index = 1; index < reds.length - 1; index += 1) {
      if (reds[index]! < reds[index - 1]! && reds[index]! <= reds[index + 1]! && reds[index]! < 200) dips += 1;
    }
    const biggestStep = Math.max(...reds.slice(1).map((red, index) => Math.abs(red - reds[index]!)));
    expect(dips).toBeGreaterThanOrEqual(3);
    expect(Math.min(...reds)).toBeLessThan(40); // the tint does reach the pixel
    expect(biggestStep).toBeLessThan(110); // no jump from the look to the tint in one frame (the old flash jumped 255 in one)
    expect(centres.filter((pixel) => pixel.join() !== WHITE.join()).length).toBeGreaterThan(centres.length * 0.8);
    expect(centres[centres.length - 1]).toEqual(WHITE);
    expect(await page.evaluate(() => window.handleHarness.centre())).toEqual(WHITE);
  });

  test('R17 the thumbnail is a 320 by 240 JPEG of the view that is not a single colour', async ({ page }) => {
    const thumbnail = await page.evaluate(() => window.handleHarness.thumbnail());
    expect(thumbnail).toMatchObject({ type: 'image/jpeg', width: 320, height: 240 });
    expect(thumbnail.differing).toBeGreaterThan(1000);
    expect(thumbnail.differing).toBeLessThan(320 * 240 - 1000);
  });

  test('R17 moving the camera reaches onCameraChange listeners', async ({ page }) => {
    const { x, y } = await middle(page);
    await expect.poll(() => page.evaluate(() => window.handleHarness.cameraChanges())).toBeGreaterThan(0); // framing the model counts as one
    const before = await page.evaluate(() => window.handleHarness.cameraChanges());
    await page.mouse.move(x, y);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(x + 80, y + 20, { steps: 8 });
    await page.mouse.up({ button: 'right' });
    await expect.poll(() => page.evaluate(() => window.handleHarness.cameraChanges())).toBeGreaterThan(before);
  });
});
