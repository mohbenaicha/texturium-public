import { expect, test, type Page } from '@playwright/test';

interface CornerHarness {
  projection: () => string;
  distance: () => number;
  viewDirection: () => number[];
  position: () => number[];
  resetView: () => void;
}
declare global {
  interface Window {
    cornerHarness: CornerHarness;
  }
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  await page.goto('/tests/ui/viewport.corner.html');
  await page.waitForFunction(() => window.cornerHarness !== undefined);
});

const box = async (page: Page, testId: string) => (await page.getByTestId(testId).boundingBox())!;
const centreOf = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

test.describe('viewport corner (R11-R13, R16)', () => {
  test('R11 the gizmo is at the top-right of the viewport with the gear and camera icons under it, gear on the left', async ({ page }) => {
    const viewport = await box(page, 'viewport');
    const gizmo = await box(page, 'viewport-gizmo');
    const gear = await box(page, 'viewport-gear');
    const camera = await box(page, 'viewport-camera');
    expect(viewport.x + viewport.width - (gizmo.x + gizmo.width)).toBeLessThan(40);
    expect(gizmo.y - viewport.y).toBeLessThan(40);
    expect(gear.y).toBeGreaterThanOrEqual(gizmo.y + gizmo.height - 1);
    expect(Math.abs(gear.y - camera.y)).toBeLessThanOrEqual(1);
    expect(gear.x + gear.width).toBeLessThanOrEqual(camera.x);
    expect(gear.x).toBeGreaterThanOrEqual(gizmo.x - 1);
    expect(camera.x + camera.width).toBeLessThanOrEqual(gizmo.x + gizmo.width + 1);
  });

  test('R12 the camera icon switches between perspective and orthographic and changes its picture, with no text toggle', async ({ page }) => {
    const camera = page.getByTestId('viewport-camera');
    const icon = camera.locator('[data-icon]');
    await expect(icon).toHaveAttribute('data-icon', 'perspective');
    await camera.click();
    await expect(icon).toHaveAttribute('data-icon', 'orthographic');
    expect(await page.evaluate(() => window.cornerHarness.projection())).toBe('orthographic');
    await camera.click();
    await expect(icon).toHaveAttribute('data-icon', 'perspective');
    expect(await page.evaluate(() => window.cornerHarness.projection())).toBe('perspective');
    expect(await page.evaluate(() => document.body.innerText)).not.toMatch(/ortho|persp/i);
  });

  test('R12 the camera icon stays visible in both projections, drawn as the supplied picture and not as a flat tint', async ({ page }) => {
    const camera = page.getByTestId('viewport-camera');
    for (const name of ['perspective', 'orthographic']) {
      const icon = camera.locator(`[data-icon="${name}"]`);
      await expect(icon).toBeVisible();
      const look = await icon.evaluate((element) => {
        const style = getComputedStyle(element);
        return { background: style.backgroundImage, mask: style.maskImage, opacity: Number(style.opacity), width: element.getBoundingClientRect().width };
      });
      expect(look.background).toContain(name);
      expect(look.mask).toBe('none');
      expect(look.opacity).toBeGreaterThan(0.5);
      expect(look.width).toBeGreaterThanOrEqual(24);
      await camera.click();
    }
  });

  test('R13 each of the six gizmo discs gives an orthographic view from that side', async ({ page }) => {
    const sides: Record<string, number[]> = { '+X': [1, 0, 0], '-X': [-1, 0, 0], '+Y': [0, 1, 0], '-Y': [0, -1, 0], '+Z': [0, 0, 1], '-Z': [0, 0, -1] };
    for (const [name, side] of Object.entries(sides)) {
      // Looking along an axis hides the opposite disc behind this one, so each click starts from the default view.
      await page.evaluate(() => window.cornerHarness.resetView());
      await page.getByRole('button', { name: `View from ${name}` }).click();
      await expect.poll(() => page.evaluate(() => window.cornerHarness.projection())).toBe('orthographic');
      await expect
        .poll(async () => {
          const direction = await page.evaluate(() => window.cornerHarness.viewDirection());
          return -(direction[0]! * side[0]! + direction[1]! * side[1]! + direction[2]! * side[2]!);
        })
        .toBeGreaterThan(0.9999);
    }
  });

  test('R13 the gizmo turns with the camera, +X on the right and +Z toward the viewer after looking from +Z', async ({ page }) => {
    await page.getByRole('button', { name: 'View from +Z' }).click();
    await expect.poll(() => page.evaluate(() => window.cornerHarness.position()[2]!)).toBeGreaterThan(1);
    await expect
      .poll(async () => {
        const gizmo = centreOf(await box(page, 'viewport-gizmo'));
        const plusX = centreOf((await page.getByRole('button', { name: 'View from +X' }).boundingBox())!);
        return { right: plusX.x > gizmo.x + 10, level: Math.abs(plusX.y - gizmo.y) < 2 };
      })
      .toEqual({ right: true, level: true });

    await page.getByRole('button', { name: 'View from +X' }).click();
    await expect
      .poll(async () => {
        const gizmo = centreOf(await box(page, 'viewport-gizmo'));
        const plusZ = centreOf((await page.getByRole('button', { name: 'View from +Z' }).boundingBox())!);
        return plusZ.x < gizmo.x - 10;
      })
      .toBe(true);
  });

  test('R16 the hint sits at the bottom-left of the viewport and reads as specified', async ({ page }) => {
    const viewport = await box(page, 'viewport');
    const hint = page.getByText('Right-drag orbit, middle-drag pan, scroll zoom');
    await expect(hint).toBeVisible();
    const hintBox = (await hint.boundingBox())!;
    expect(hintBox.x - viewport.x).toBeLessThan(40);
    expect(viewport.y + viewport.height - (hintBox.y + hintBox.height)).toBeLessThan(40);
  });

  test('R16 scrolling over the hint or the empty corner area still zooms the view', async ({ page }) => {
    const viewport = await box(page, 'viewport');
    const before = await page.evaluate(() => window.cornerHarness.distance());
    const hint = (await page.getByText('Right-drag orbit, middle-drag pan, scroll zoom').boundingBox())!;
    await page.mouse.move(hint.x + 10, hint.y + hint.height / 2);
    await page.mouse.wheel(0, -300);
    await expect.poll(() => page.evaluate(() => window.cornerHarness.distance())).toBeLessThan(before);
    const afterHint = await page.evaluate(() => window.cornerHarness.distance());
    await page.mouse.move(viewport.x + viewport.width - 10, viewport.y + viewport.height / 2);
    await page.mouse.wheel(0, -300);
    await expect.poll(() => page.evaluate(() => window.cornerHarness.distance())).toBeLessThan(afterHint);
  });

  test('R14 the gear opens the settings under the corner icons, shows pressed while open, and clicking it again closes them', async ({ page }) => {
    const gear = page.getByTestId('viewport-gear');
    const settings = page.getByRole('dialog', { name: 'Viewport settings' });
    await expect(gear).toHaveAttribute('aria-pressed', 'false');
    await expect(settings).toHaveCount(0);
    await gear.click();
    await expect(gear).toHaveAttribute('aria-pressed', 'true');
    await expect(settings).toBeVisible();
    const viewport = await box(page, 'viewport');
    const panel = (await settings.boundingBox())!;
    const gearBox = await box(page, 'viewport-gear');
    expect(panel.y).toBeGreaterThanOrEqual(gearBox.y + gearBox.height);
    expect(panel.x + panel.width).toBeLessThanOrEqual(viewport.x + viewport.width + 1);
    expect(panel.x).toBeGreaterThanOrEqual(viewport.x);
    await gear.click();
    await expect(settings).toHaveCount(0);
    await expect(gear).toHaveAttribute('aria-pressed', 'false');
  });

  test('R14 the settings close with Escape and with a click on the viewport', async ({ page }) => {
    const settings = page.getByRole('dialog', { name: 'Viewport settings' });
    await page.getByTestId('viewport-gear').click();
    await expect(settings).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(settings).toHaveCount(0);
    await page.getByTestId('viewport-gear').click();
    await expect(settings).toBeVisible();
    const viewport = await box(page, 'viewport');
    await page.mouse.click(viewport.x + 60, viewport.y + 200);
    await expect(settings).toHaveCount(0);
  });

  test('R14 the opened settings hold every control and a change reaches the viewport settings', async ({ page }) => {
    await page.getByTestId('viewport-gear').click();
    const settings = page.getByRole('dialog', { name: 'Viewport settings' });
    for (const [group, name] of [['Light', 'Intensity'], ['Light', 'Rotation'], ['Metal', 'Strength'], ['Metal', 'Contrast'], ['Roughness', 'Strength'], ['Roughness', 'Contrast'], ['Normal', 'Strength'], ['Normal', 'Contrast'], ['Shading', 'Angle']] as const) {
      await expect(settings.getByRole('group', { name: group }).getByRole('slider', { name })).toBeVisible();
    }
    for (const name of ['Smooth', 'Flat']) await expect(settings.getByRole('group', { name: 'Shading' }).getByRole('radio', { name })).toBeVisible();
    for (const name of ['Auto rotate', 'Background', 'Wireframe']) {
      await expect(settings.getByRole('switch', { name })).toBeAttached();
    }
    await expect(settings.getByRole('combobox', { name: 'HDRI' })).toBeVisible();
    await settings.getByText('Wireframe').click();
    await expect(settings.getByRole('switch', { name: 'Wireframe' })).toBeChecked();
    expect(await page.evaluate(() => (window as unknown as { cornerPatches: unknown[] }).cornerPatches)).toContainEqual({ wireframe: true });
  });

  test('R22 a gizmo disc can be reached and used from the keyboard and shows the focus ring', async ({ page }) => {
    const disc = page.getByRole('button', { name: 'View from -Y' });
    await disc.focus();
    await page.keyboard.press('Tab'); // moves on, then back, so the ring is a keyboard focus
    await page.keyboard.press('Shift+Tab');
    await expect(disc).toBeFocused();
    expect(await disc.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => window.cornerHarness.projection())).toBe('orthographic');
    await expect.poll(() => page.evaluate(() => window.cornerHarness.viewDirection()[1]!)).toBeGreaterThan(0.9999);
  });
});
