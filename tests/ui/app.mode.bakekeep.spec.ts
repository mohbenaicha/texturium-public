import { writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { generateSet, openHarness, RUN_TIMEOUT, toolbar, viewportCanvas } from './appModeSupport';

const DARK = 24; // a pixel whose three channels are all below this is black
const LIT = 40; // a pixel with a channel at or above this is not
const MODEL_AREA = { x: 315, y: 60, width: 545, height: 680 }; // the 3D view of the 1280x760 harness page, clear of the side panels and the view buttons
// Each has its own albedo texture; the last two have several materials. Only the gun runs by default (about 20 s a model); BAKEKEEP_ALL=1 runs all three.
const MODELS = process.env['BAKEKEEP_ALL'] === undefined ? (['gun.glb'] as const) : (['gun.glb', 'bandage-head.glb', 'skeleton-prince.glb'] as const);

// Pixels inside the model's area that were lit before the bake and are black after it, and how many were lit before (the browser decodes the pictures).
async function countTurnedBlack(page: Page, before: Buffer, after: Buffer): Promise<{ turnedBlack: number; modelPixels: number }> {
  return page.evaluate(async ({ beforeBase64, afterBase64, dark, lit, area }) => {
    const read = async (base64: string) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      context.drawImage(bitmap, 0, 0);
      return context.getImageData(area.x, area.y, area.width, area.height).data;
    };
    const [was, now] = [await read(beforeBase64), await read(afterBase64)];
    let turnedBlack = 0;
    let modelPixels = 0;
    for (let at = 0; at < was.length; at += 4) {
      if (Math.max(was[at]!, was[at + 1]!, was[at + 2]!) < lit) continue;
      modelPixels += 1;
      if (now[at]! < dark && now[at + 1]! < dark && now[at + 2]! < dark) turnedBlack += 1;
    }
    return { turnedBlack, modelPixels };
  }, { beforeBase64: before.toString('base64'), afterBase64: after.toString('base64'), dark: DARK, lit: LIT, area: MODEL_AREA });
}

// A picture of the 3D view for the eye: a pixel the bake left as it was keeps its colour; every pixel the bake repainted is dark blue.
async function drawKeptMap(page: Page, before: Buffer, after: Buffer): Promise<Buffer> {
  const base64 = await page.evaluate(async ({ beforeBase64, afterBase64, area }) => {
    const read = async (text: string) => {
      const bytes = Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      context.drawImage(bitmap, 0, 0);
      return { context, canvas, image: context.getImageData(0, 0, bitmap.width, bitmap.height) };
    };
    const was = await read(beforeBase64);
    const now = await read(afterBase64);
    const out = new ImageData(was.canvas.width, was.canvas.height);
    for (let y = 0; y < out.height; y += 1) {
      for (let x = 0; x < out.width; x += 1) {
        const at = (y * out.width + x) * 4;
        const inside = x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height;
        const kept = [0, 1, 2].every((k) => Math.abs(was.image.data[at + k]! - now.image.data[at + k]!) <= 12);
        const colour = inside && !kept ? [20, 40, 130] : [was.image.data[at]!, was.image.data[at + 1]!, was.image.data[at + 2]!];
        out.data.set([...colour, 255], at);
      }
    }
    was.context.putImageData(out, 0, 0);
    const blob = await was.canvas.convertToBlob({ type: 'image/png' });
    const buffer = new Uint8Array(await blob.arrayBuffer());
    let text = '';
    for (const byte of buffer) text += String.fromCharCode(byte);
    return btoa(text);
  }, { beforeBase64: before.toString('base64'), afterBase64: after.toString('base64'), area: MODEL_AREA });
  return Buffer.from(base64, 'base64');
}

// Engine R56, mode R32 in the real app on the real GPU, on a model that has its own albedo texture: a set whose views leave surfaces unreached, then Bake.
// The surfaces no view reached must keep the model's texture: next to none of what was lit before the bake may be black after it.
for (const model of MODELS) test(`engine R56 Bake keeps ${model}'s own texture where no view reaches: nothing lit turns black`, async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  await openHarness(page, `?model=fixture:${model}`);
  await page.getByTestId('shell-left').getByRole('radio', { name: 'Albedo' }).check(); // the flat colour view: the picture, with no lighting
  const before = await viewportCanvas(page).screenshot();

  const t0 = Date.now();
  await generateSet(page, 'first stone');
  console.log(`generate ${Date.now() - t0} ms`);
  const maxAngle = toolbar(page).getByRole('slider', { name: 'Max angle' });
  await maxAngle.focus();
  await maxAngle.press('Home'); // the narrowest angle: every face turned away from a view is left unprojected
  await page.getByRole('button', { name: 'Bake', exact: true }).click();
  await expect(toolbar(page)).toBeHidden({ timeout: RUN_TIMEOUT });
  await expect.poll(async () => (await viewportCanvas(page).screenshot()).equals(before), { timeout: RUN_TIMEOUT }).toBe(false);
  const after = await viewportCanvas(page).screenshot();
  console.log(`generate+bake ${Date.now() - t0} ms`);

  writeFileSync(testInfo.outputPath(`${model}-before-bake.png`), before);
  writeFileSync(testInfo.outputPath(`${model}-after-bake.png`), after);
  writeFileSync(testInfo.outputPath(`${model}-kept-map.png`), await drawKeptMap(page, before, after));
  const { turnedBlack, modelPixels } = await countTurnedBlack(page, before, after);
  console.log(`${model}: pixels lit before the bake: ${modelPixels}; of them black after: ${turnedBlack}`);
  expect(modelPixels).toBeGreaterThan(10_000); // the area really holds the model
  expect(turnedBlack).toBeLessThanOrEqual(Math.round(modelPixels * 0.01));
});
