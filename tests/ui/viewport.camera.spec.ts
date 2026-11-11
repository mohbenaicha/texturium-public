import { expect, test, type Page } from '@playwright/test';

interface CameraState {
  position: [number, number, number];
  target: [number, number, number];
  projection: 'perspective' | 'orthographic';
  distance: number;
}
interface CameraHarness {
  cameraState: () => CameraState;
  contextMenuPrevented: () => boolean;
  snapToAxis: (axis: string) => void;
  setProjection: (projection: 'perspective' | 'orthographic') => void;
  resetView: () => void;
  frameBounds: (min: number[], max: number[]) => void;
  callsWithoutModel: () => { error: string | null; modelAssetUndefined: boolean; replaced: boolean };
  viewDirection: () => [number, number, number];
  orthoHeight: () => number;
  perspectiveHeightAtTarget: () => number;
}
declare global {
  interface Window {
    cameraHarness: CameraHarness;
  }
}

const state = (page: Page): Promise<CameraState> => page.evaluate(() => window.cameraHarness.cameraState());
const near = (a: number[], b: number[], tolerance = 1e-6): boolean => a.every((value, index) => Math.abs(value - b[index]!) <= tolerance);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await page.goto('/tests/ui/viewport.html');
  await page.waitForFunction(() => window.cameraHarness !== undefined);
});

async function drag(page: Page, button: 'left' | 'middle' | 'right', dx: number, dy: number): Promise<void> {
  await page.mouse.move(400, 300);
  await page.mouse.down({ button });
  await page.mouse.move(400 + dx / 2, 300 + dy / 2, { steps: 4 });
  await page.mouse.move(400 + dx, 300 + dy, { steps: 4 });
  await page.mouse.up({ button });
}

test.describe('camera input contract (R16)', () => {
  test('R16 right-drag orbits: the camera moves around a fixed target at the same distance', async ({ page }) => {
    const before = await state(page);
    await drag(page, 'right', 120, 40);
    const after = await state(page);
    expect(near(after.position, before.position, 1e-3)).toBe(false);
    expect(near(after.target, before.target)).toBe(true);
    expect(after.distance).toBeCloseTo(before.distance, 4);
  });

  test('R16 middle-drag pans: camera and target move together and the distance is unchanged', async ({ page }) => {
    const before = await state(page);
    await drag(page, 'middle', 100, 60);
    const after = await state(page);
    expect(near(after.target, before.target, 1e-3)).toBe(false);
    expect(after.distance).toBeCloseTo(before.distance, 4);
    const cameraShift = after.position.map((value, index) => value - before.position[index]!);
    const targetShift = after.target.map((value, index) => value - before.target[index]!);
    expect(near(cameraShift, targetShift, 1e-4)).toBe(true);
  });

  test('R16 the wheel zooms: the distance changes and the target stays', async ({ page }) => {
    const before = await state(page);
    await page.mouse.move(400, 300);
    await page.mouse.wheel(0, -300);
    await expect.poll(async () => (await state(page)).distance).toBeLessThan(before.distance);
    expect(near((await state(page)).target, before.target)).toBe(true);
    await page.mouse.wheel(0, 900);
    await expect.poll(async () => (await state(page)).distance).toBeGreaterThan(before.distance);
  });

  test('R16 left-drag never moves the camera', async ({ page }) => {
    const before = await state(page);
    await drag(page, 'left', 150, 80);
    expect(await state(page)).toEqual(before);
  });

  test('R16 the browser context menu is suppressed on the canvas', async ({ page }) => {
    expect(await page.evaluate(() => window.cameraHarness.contextMenuPrevented())).toBe(true);
  });

  test('R16 double-click resets the view', async ({ page }) => {
    const initial = await state(page);
    await drag(page, 'right', 150, 60);
    await page.mouse.dblclick(400, 300);
    await expect.poll(async () => near((await state(page)).position, initial.position, 1e-3)).toBe(true);
  });
});

test.describe('camera rig in the viewport (R12, R13)', () => {
  test('R12 switching projection keeps the camera and the apparent size', async ({ page }) => {
    const before = await state(page);
    await page.evaluate(() => window.cameraHarness.setProjection('orthographic'));
    const after = await state(page);
    expect(after.projection).toBe('orthographic');
    expect(near(after.position, before.position)).toBe(true);
    const heights = await page.evaluate(() => ({ ortho: window.cameraHarness.orthoHeight(), persp: window.cameraHarness.perspectiveHeightAtTarget() }));
    expect(heights.ortho).toBeCloseTo(heights.persp, 4);
  });

  test('R13 snapping to an axis shows an orthographic view along that axis', async ({ page }) => {
    const axes: Record<string, [number, number, number]> = { '+x': [1, 0, 0], '-x': [-1, 0, 0], '+y': [0, 1, 0], '-y': [0, -1, 0], '+z': [0, 0, 1], '-z': [0, 0, -1] };
    for (const [axis, fromSide] of Object.entries(axes)) {
      await page.evaluate((name) => window.cameraHarness.snapToAxis(name), axis);
      await expect.poll(async () => (await state(page)).projection).toBe('orthographic');
      await expect
        .poll(async () => {
          const direction = await page.evaluate(() => window.cameraHarness.viewDirection());
          return -(direction[0] * fromSide[0] + direction[1] * fromSide[1] + direction[2] * fromSide[2]);
        })
        .toBeGreaterThan(0.9999);
    }
  });

  test('R13 reset view returns to the default view and keeps the projection', async ({ page }) => {
    const initial = await state(page);
    await page.evaluate(() => window.cameraHarness.snapToAxis('+x'));
    await page.evaluate(() => window.cameraHarness.resetView());
    await expect.poll(async () => near((await state(page)).position, initial.position, 1e-3)).toBe(true);
    expect((await state(page)).projection).toBe('orthographic');
  });
});

test('shared/materialgen-prep R35 the model calls do nothing and do not throw while no model was loaded', async ({ page }) => {
  const result = await page.evaluate(() => window.cameraHarness.callsWithoutModel());
  expect(result).toEqual({ error: null, modelAssetUndefined: true, replaced: false });
});

test('shared/materialgen-prep R38 frameBounds centres the box, keeps it in view, and resetView returns to that framing', async ({ page }) => {
  await page.evaluate(() => window.cameraHarness.frameBounds([10, 0, 0], [12, 2, 2]));
  const framed = await state(page);
  expect(near(framed.target, [11, 1, 1])).toBe(true);
  expect(framed.distance).toBeGreaterThan(Math.sqrt(3)); // farther than the box's bounding radius, so all of it fits
  await drag(page, 'right', 120, 60);
  expect((await state(page)).position).not.toEqual(framed.position);
  await page.evaluate(() => window.cameraHarness.resetView());
  const reset = await state(page);
  expect(near(reset.target, [11, 1, 1])).toBe(true);
  expect(Math.abs(reset.distance - framed.distance)).toBeLessThan(1e-6);
});
