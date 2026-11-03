import { expect, test, type Page } from '@playwright/test';

interface MeshState {
  selected: number;
  canUndo: boolean;
  hasChanges: boolean;
  tool: string;
  gizmo: string;
  phase: string;
  notice: string | null;
  hidden: number;
  elements: number;
}
interface MeshHarness {
  load: (fileName: string) => Promise<{ ok: boolean; message?: string }>;
  start: () => { ok: boolean; reason?: string; elements?: number };
  stop: () => void;
  state: () => MeshState;
  selectAll: () => void;
  hideSelection: () => void;
  showAll: () => void;
  undo: () => void;
  merge: (distance: number) => { ok: boolean; notice: string | null };
  setTool: (tool: 'box' | 'lasso') => void;
  setGizmo: (operation: 'move' | 'rotate' | 'scale') => void;
  greenPixels: () => number;
  countColour: (dataUrl: string, r: number, g: number, b: number, tolerance: number) => Promise<number>;
  clearSelection: () => void;
  frame: () => void;
  canvasRect: () => { x: number; y: number; width: number; height: number };
}
declare global {
  interface Window {
    meshHarness: MeshHarness;
  }
}

const state = (page: Page): Promise<MeshState> => page.evaluate(() => window.meshHarness.state());

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/ui/meshEdit.html');
  await page.waitForFunction(() => window.meshHarness !== undefined);
  const loaded = await page.evaluate(() => window.meshHarness.load('dow2-nob-heads-9k.glb'));
  expect(loaded.ok).toBe(true);
  const started = await page.evaluate(() => window.meshHarness.start());
  expect(started.ok, started.reason).toBe(true);
});

// Clicks on a grid of points over the canvas until one selects something; returns the point.
async function clickOnModel(page: Page, modifiers: ('Control' | 'Shift' | 'Alt')[] = []): Promise<{ x: number; y: number } | null> {
  const rect = await page.evaluate(() => window.meshHarness.canvasRect());
  for (const fy of [0.5, 0.4, 0.6, 0.3, 0.7]) {
    for (const fx of [0.5, 0.4, 0.6, 0.3, 0.7]) {
      const x = rect.x + rect.width * fx;
      const y = rect.y + rect.height * fy;
      const before = await state(page);
      for (const key of modifiers) await page.keyboard.down(key);
      await page.mouse.click(x, y);
      for (const key of modifiers) await page.keyboard.up(key);
      const after = await state(page);
      if (after.selected !== before.selected || after.hidden !== before.hidden) return { x, y };
    }
  }
  return null;
}

test.describe('mesh edit at a fractional pixel ratio (mesh/edit R6, R10)', () => {
  test.use({ deviceScaleFactor: 1.3 });

  test('R6 a click selects and R10 Ctrl+click hides on a 1.3 pixel ratio display', async ({ page }) => {
    expect(await clickOnModel(page)).not.toBeNull();
    expect(await clickOnModel(page, ['Control'])).not.toBeNull();
  });
});

test.describe('mesh edit on a real GPU (mesh/edit R6-R21)', () => {
  test('R6 a click on the model selects an element through the id render', async ({ page }) => {
    const hit = await clickOnModel(page);
    expect(hit).not.toBeNull();
    expect((await state(page)).selected).toBeGreaterThan(0);
  });

  test('R6 a click on the background clears the selection', async ({ page }) => {
    await page.evaluate(() => window.meshHarness.selectAll());
    expect((await state(page)).selected).toBeGreaterThan(0);
    const rect = await page.evaluate(() => window.meshHarness.canvasRect());
    await page.mouse.click(rect.x + 3, rect.y + 3);
    expect((await state(page)).selected).toBe(0);
  });

  test('R8 a selected element is outlined in orange along its silhouette and an unselected one is not', async ({ page }) => {
    const outlinePixels = async (): Promise<number> => {
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const png = await page.locator('canvas').screenshot();
      return page.evaluate((url) => window.meshHarness.countColour(url, 0xff, 0x8a, 0x1f, 6), `data:image/png;base64,${png.toString('base64')}`);
    };
    expect(await outlinePixels()).toBeLessThan(10);
    await page.evaluate(() => window.meshHarness.selectAll());
    expect(await outlinePixels()).toBeGreaterThan(100);
    await page.evaluate(() => window.meshHarness.clearSelection());
    expect(await outlinePixels()).toBeLessThan(10);
  });

  test('R10 and R11 Ctrl+click hides an element and the hidden part is drawn green', async ({ page }) => {
    const greenBefore = await page.evaluate(() => window.meshHarness.greenPixels());
    const hit = await clickOnModel(page, ['Control']);
    expect(hit).not.toBeNull();
    expect((await state(page)).hidden).toBe(1);
    const greenAfter = await page.evaluate(() => window.meshHarness.greenPixels());
    expect(greenAfter).toBeGreaterThan(greenBefore);
    await page.keyboard.down('Control');
    await page.mouse.click(hit!.x, hit!.y); // a second Ctrl+click on the green part shows it again
    await page.keyboard.up('Control');
    expect((await state(page)).hidden).toBe(0);
  });

  test('R15 G with the pointer over the canvas starts a move and Escape cancels it', async ({ page }) => {
    await page.evaluate(() => window.meshHarness.selectAll());
    const rect = await page.evaluate(() => window.meshHarness.canvasRect());
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.keyboard.press('g');
    expect((await state(page)).phase).not.toBe('idle');
    await page.keyboard.press('Escape');
    const after = await state(page);
    expect(after.phase).toBe('idle');
    expect(after.hasChanges).toBe(false);
  });

  test('R15 with an axis chosen a dotted line in the axis colour crosses the viewport, and it is gone when the transform ends', async ({ page }) => {
    // Pixels where green clearly leads red and blue: the line is thin and blends with what is behind it, so its exact tint varies.
    const greenish = async (): Promise<number> => {
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const png = await page.locator('canvas').screenshot();
      return page.evaluate(async (url) => {
        const bitmap = await createImageBitmap(await (await fetch(url)).blob());
        const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
        context.drawImage(bitmap, 0, 0);
        const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
        let count = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i + 1]! - data[i]! > 20 && data[i + 1]! - data[i + 2]! > 40) count += 1;
        return count;
      }, `data:image/png;base64,${png.toString('base64')}`);
    };
    await page.evaluate(() => window.meshHarness.selectAll());
    const rect = await page.evaluate(() => window.meshHarness.canvasRect());
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.keyboard.press('g');
    const noAxis = await greenish();
    await page.keyboard.press('z'); // the Z key is the vertical axis (three's Y, green)
    expect(await greenish()).toBeGreaterThan(noAxis + 100); // its line adds a run of green pixels across the view
    await page.keyboard.press('z');
    expect(await greenish()).toBeLessThan(noAxis + 20); // pressing Z again frees the axis and the line goes
    await page.keyboard.press('Escape');
  });

  test('R15 and R23 G then X then moving the mouse moves the selection with no button held, a click commits and leaves an undo step', async ({ page }) => {
    await page.evaluate(() => window.meshHarness.selectAll());
    const rect = await page.evaluate(() => window.meshHarness.canvasRect());
    const cx = rect.x + rect.width / 2;
    const cy = rect.y + rect.height / 2;
    await page.mouse.move(cx, cy);
    await page.keyboard.press('g');
    await page.keyboard.press('x');
    await page.mouse.move(cx + 60, cy, { steps: 5 });
    expect((await state(page)).phase).not.toBe('idle'); // still running: moving did not need a click
    await page.mouse.click(cx + 60, cy);
    const after = await state(page);
    expect(after.phase).toBe('idle');
    expect(after.canUndo).toBe(true);
    expect(after.hasChanges).toBe(true);
    await page.keyboard.press('Control+z');
    expect((await state(page)).hasChanges).toBe(false);
  });

  test('R7 a box drag selects what lies under it', async ({ page }) => {
    await page.evaluate(() => window.meshHarness.setTool('box'));
    const rect = await page.evaluate(() => window.meshHarness.canvasRect());
    await page.mouse.move(rect.x + 20, rect.y + 20);
    await page.mouse.down();
    await page.mouse.move(rect.x + rect.width - 20, rect.y + rect.height - 20, { steps: 8 });
    await page.mouse.up();
    expect((await state(page)).selected).toBeGreaterThan(0);
  });

  test('R7 a lasso drag selects what lies inside it', async ({ page }) => {
    await page.evaluate(() => window.meshHarness.setTool('lasso'));
    const rect = await page.evaluate(() => window.meshHarness.canvasRect());
    const points = [[20, 20], [rect.width - 20, 20], [rect.width - 20, rect.height - 20], [20, rect.height - 20], [20, 25]] as const;
    await page.mouse.move(rect.x + points[0][0], rect.y + points[0][1]);
    await page.mouse.down();
    for (const [px, py] of points.slice(1)) await page.mouse.move(rect.x + px, rect.y + py, { steps: 5 });
    await page.mouse.up();
    expect((await state(page)).selected).toBeGreaterThan(0);
  });

  test('R19 and R21 merge by distance reports what it did', async ({ page }) => {
    const result = await page.evaluate(() => window.meshHarness.merge(0.001));
    expect(result.ok).toBe(true);
    expect(result.notice).toMatch(/Welded|Nothing to merge/);
  });

  test('R14 the gizmo can be switched between move, rotate and scale', async ({ page }) => {
    await page.evaluate(() => window.meshHarness.selectAll());
    for (const operation of ['rotate', 'scale', 'move'] as const) {
      await page.evaluate((op) => window.meshHarness.setGizmo(op), operation);
      expect((await state(page)).gizmo).toBe(operation);
    }
  });
});
