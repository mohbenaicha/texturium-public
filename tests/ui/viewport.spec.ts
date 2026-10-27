import { expect, test, type Page } from '@playwright/test';

interface Harness {
  viewport: { dispose: () => void; invalidate: () => void; renderer: { getPixelRatio: () => number } };
  events: string[];
  frames: () => number;
  canvasSize: () => { width: number; height: number; cssWidth: number; cssHeight: number };
  readCenterPixel: () => number[];
  loseContext: () => void;
  restoreContext: () => void;
}
declare global {
  interface Window {
    viewportHarness: Harness;
  }
}

const RED = [255, 0, 0, 255];

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/ui/viewport.html');
  await page.waitForFunction(() => window.viewportHarness !== undefined);
});

const size = (page: Page) => page.evaluate(() => window.viewportHarness.canvasSize());
const frames = (page: Page) => page.evaluate(() => window.viewportHarness.frames());

test.describe('viewport core (R18)', () => {
  test('R18 the canvas fills its container at the device pixel ratio', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 480 });
    const ratio = await page.evaluate(() => window.devicePixelRatio);
    await expect
      .poll(() => size(page))
      .toMatchObject({ cssWidth: 640, cssHeight: 480, width: Math.round(640 * ratio), height: Math.round(480 * ratio) });
    expect(await page.evaluate(() => window.viewportHarness.readCenterPixel())).toEqual(RED);
  });

  test('R18 a window resize updates the canvas', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 480 });
    await expect.poll(() => size(page)).toMatchObject({ cssWidth: 640 });
    await page.setViewportSize({ width: 900, height: 500 });
    await expect.poll(() => size(page)).toMatchObject({ cssWidth: 900, cssHeight: 500 });
  });

  test('viewport-layout R29 a resize is drawn in the same frame it happens in, so the cleared canvas is never painted empty', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 480 });
    await expect.poll(() => size(page)).toMatchObject({ cssWidth: 640 });
    await page.waitForTimeout(100); // the first draws are done
    const drawnBeforeNextFrame = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const { container, frames } = window.viewportHarness as unknown as { container: HTMLElement; frames: () => number };
          requestAnimationFrame(() => {
            const before = frames();
            container.style.width = '420px'; // resized between frames: the observer runs in this frame, before it is painted
            requestAnimationFrame(() => resolve(frames() - before)); // this callback runs ahead of any frame the viewport asked for during that observer
          });
        }),
    );
    expect(drawnBeforeNextFrame).toBeGreaterThanOrEqual(1);
  });

  test('viewport-layout R24 after a thumbnail is taken the view is drawn again, so the picture left on screen has its grid', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 480 });
    await page.waitForTimeout(150);
    const { before, drawnInTheCall } = await page.evaluate(() => {
      const harness = window.viewportHarness;
      const first = harness.frames();
      void (harness.viewport as unknown as { captureThumbnail(): Promise<Blob> }).captureThumbnail();
      return { before: first, drawnInTheCall: harness.frames() - first }; // only the grid-less draw of the capture has happened so far
    });
    expect(drawnInTheCall).toBe(1);
    await expect.poll(async () => (await frames(page)) - before).toBe(2);
  });

  test('R18 a container hidden then shown returns to the right size and is never zero-sized', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 480 });
    await expect.poll(() => size(page)).toMatchObject({ cssWidth: 640 });
    await page.evaluate(() => {
      document.getElementById('pane')!.style.display = 'none';
    });
    await page.setViewportSize({ width: 800, height: 600 });
    const whileHidden = await size(page);
    expect(whileHidden.width).toBeGreaterThan(0);
    expect(whileHidden.height).toBeGreaterThan(0);
    await page.evaluate(() => {
      document.getElementById('pane')!.style.display = 'block';
    });
    await expect.poll(() => size(page)).toMatchObject({ cssWidth: 800, cssHeight: 600 });
    expect(await page.evaluate(() => window.viewportHarness.readCenterPixel())).toEqual(RED);
  });

  test('R18 a device pixel ratio change updates the canvas resolution', async ({ page }) => {
    // Chrome only reports a ratio change when Playwright's own viewport size has not been set first, so size and ratio are both set through one CDP override.
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setDeviceMetricsOverride', { width: 640, height: 480, deviceScaleFactor: 2, mobile: false });
    await expect.poll(() => page.evaluate(() => window.viewportHarness.viewport.renderer.getPixelRatio())).toBe(2);
    await expect.poll(() => size(page)).toMatchObject({ width: 1280, height: 960, cssWidth: 640, cssHeight: 480 });
    expect(await page.evaluate(() => window.viewportHarness.readCenterPixel())).toEqual(RED);
  });

  test('R18 a lost context stops rendering, and after restore the scene is drawn again', async ({ page }) => {
    expect(await page.evaluate(() => window.viewportHarness.readCenterPixel())).toEqual(RED);
    await page.evaluate(() => window.viewportHarness.loseContext());
    await expect.poll(() => page.evaluate(() => window.viewportHarness.events)).toContain('context-lost');
    const framesWhenLost = await frames(page);
    await page.evaluate(() => window.viewportHarness.viewport.invalidate());
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await frames(page)).toBe(framesWhenLost);

    await page.evaluate(() => window.viewportHarness.restoreContext());
    await expect.poll(() => page.evaluate(() => window.viewportHarness.events)).toContain('context-restored');
    await expect.poll(() => frames(page)).toBeGreaterThan(framesWhenLost);
    expect(await page.evaluate(() => window.viewportHarness.readCenterPixel())).toEqual(RED);
  });

  test('R18 dispose removes the canvas and no frame is drawn afterwards', async ({ page }) => {
    await page.evaluate(() => window.viewportHarness.viewport.dispose());
    expect(await page.locator('#container canvas').count()).toBe(0);
    await page.setViewportSize({ width: 500, height: 400 });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await page.locator('#container canvas').count()).toBe(0);
  });
});
