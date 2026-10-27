import { expect, test, type Page } from '@playwright/test';
import { buildGlb } from '../support/buildGlb';
import { createProjectFromModel } from './newProjectSupport';

const GRID = 150; // 45,000 triangles: one canvas-2D stroke of this took seconds per frame
const WHEEL_STEPS = 20;
const MAX_AVERAGE_FRAME_MS = 50;

function gridMesh() {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let j = 0; j <= GRID; j += 1) {
    for (let i = 0; i <= GRID; i += 1) {
      positions.push(i / GRID, j / GRID, 0);
      uvs.push(i / GRID, j / GRID);
    }
  }
  for (let j = 0; j < GRID; j += 1) {
    for (let i = 0; i < GRID; i += 1) {
      const a = j * (GRID + 1) + i;
      const c = a + GRID + 1;
      indices.push(a, a + 1, c, a + 1, c + 1, c);
    }
  }
  return { name: 'grid', positions, indices, uvs };
}

async function countDrawnPixels(page: Page): Promise<number> {
  return page.getByRole('img', { name: 'UV layout' }).evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    const context = copy.getContext('2d')!;
    context.drawImage(canvas, 0, 0);
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let drawn = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) drawn += 1;
    return drawn;
  });
}

test('R7: a lost and restored graphics context redraws the UV layout instead of leaving it blank', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto('/');
  await createProjectFromModel(page, { name: 'grid.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(buildGlb([gridMesh()])) });
  await page.getByRole('tab', { name: 'UV' }).click();
  await expect(page.getByTestId('uv-frame')).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => countDrawnPixels(page), { timeout: 30_000 }).toBeGreaterThan(0);

  const changes = await page.getByRole('img', { name: 'UV layout' }).evaluate(async (element) => {
    const canvas = element as HTMLCanvasElement;
    const gl = canvas.getContext('webgl')!;
    const extension = gl.getExtension('WEBGL_lose_context')!;
    const events: string[] = [];
    canvas.addEventListener('webglcontextlost', () => events.push('lost'));
    canvas.addEventListener('webglcontextrestored', () => events.push('restored'));
    extension.loseContext();
    await new Promise((resolve) => setTimeout(resolve, 100));
    extension.restoreContext();
    await new Promise((resolve) => setTimeout(resolve, 300));
    return events;
  });
  expect(changes).toEqual(['lost', 'restored']);
  await expect.poll(() => countDrawnPixels(page)).toBeGreaterThan(0);
});

test('R7: wheel-zooming a 45k-triangle UV layout stays smooth, keeps drawing, and moves the slider', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto('/');
  await createProjectFromModel(page, { name: 'grid.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from(buildGlb([gridMesh()])) });
  await page.getByRole('tab', { name: 'UV' }).click();
  const frame = page.getByTestId('uv-frame');
  await expect(frame).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => countDrawnPixels(page), { timeout: 30_000 }).toBeGreaterThan(0);
  const box = (await frame.boundingBox())!;

  await page.evaluate(() => {
    const w = window as unknown as { frameGaps: number[]; stopFrames: boolean };
    w.frameGaps = [];
    w.stopFrames = false;
    let last = performance.now();
    const tick = (now: number) => {
      w.frameGaps.push(now - last);
      last = now;
      if (!w.stopFrames) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let step = 0; step < WHEEL_STEPS; step += 1) {
    await page.mouse.wheel(0, -120);
    await page.waitForTimeout(16);
  }
  const gaps = await page.evaluate(() => {
    const w = window as unknown as { frameGaps: number[]; stopFrames: boolean };
    w.stopFrames = true;
    return w.frameGaps;
  });

  const average = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
  expect(average).toBeLessThan(MAX_AVERAGE_FRAME_MS);
  await expect.poll(() => countDrawnPixels(page)).toBeGreaterThan(0); // never blank after the gesture
  await expect.poll(async () => Number(await page.getByRole('slider', { name: 'Zoom' }).inputValue())).toBeGreaterThan(100);
});
