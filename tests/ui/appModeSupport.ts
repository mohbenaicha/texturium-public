import { expect, type Locator, type Page } from '@playwright/test';

// Shared by the app.mode specs: the harness page (`app.mode.html`), what its probe reports, and the gestures on the real viewport.
export const ONE_PIXEL_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
export const PASSWORD = 'harness-password-1'; // the vault the harness seeds
export const RUN_TIMEOUT = 120_000; // capture, the fake provider, validation and the engine session on the real GPU

export interface SetSnapshot {
  id: string;
  prompt: string;
  enhancedPrompt?: string;
  status: string;
  baked: boolean;
  brushTiles: number;
  layerValues: number[];
  tilesHash: string | null;
  bakeHash: string | null;
}

export interface Snapshot {
  sets: SetSnapshot[];
  uvSource: string;
  modelHasUvs: boolean; // the stored model file itself carries UVs
  generate: { prompt: string; referenceImages: { name: string }[] };
  providerCalls: { kind: string; prompt: string; referenceCount: number; model?: string }[];
}

declare global {
  interface Window {
    appStarted?: boolean;
    liveTextures?: () => number;
    probe?: {
      snapshot: () => Promise<Snapshot>;
      leftoverFiles: () => Promise<string[]>;
      editWrites: () => number;
      blobReads: () => string[];
      clearBlobReads: () => void;
    };
  }
}

export const snapshot = (page: Page): Promise<Snapshot> => page.evaluate(() => window.probe!.snapshot());
export const toolbar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Projection tools' });
export const generateButton = (page: Page): Locator => page.getByRole('button', { name: 'Generate', exact: true });
export const viewportCanvas = (page: Page): Locator => page.getByTestId('viewport').locator('canvas');

export async function openHarness(page: Page, query = ''): Promise<void> {
  await page.addInitScript(() => {
    // The WebGL textures that exist right now (created and not yet deleted), so a test can tell whether leaving a set freed its own.
    const live = new Set<WebGLTexture>();
    const proto = WebGL2RenderingContext.prototype;
    const create = proto.createTexture;
    const remove = proto.deleteTexture;
    proto.createTexture = function (this: WebGL2RenderingContext) {
      const texture = create.call(this);
      if (texture !== null) live.add(texture);
      return texture;
    };
    proto.deleteTexture = function (this: WebGL2RenderingContext, texture: WebGLTexture | null) {
      if (texture !== null) live.delete(texture);
      remove.call(this, texture);
    };
    window.liveTextures = () => live.size;
  });
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto(`/tests/ui/app.mode.html${query}`);
  await page.waitForFunction(() => window.appStarted === true);
}

// The key is in the harness vault, locked: the first Generate of a page asks for the password, then runs; later ones find the vault unlocked.
export async function pressGenerate(page: Page, prompt: string, unlock = true): Promise<void> {
  await page.getByRole('textbox', { name: 'Prompt' }).fill(prompt);
  await expect(generateButton(page)).toBeEnabled(); // generate R20: the stored key is known before the vault is unlocked
  await generateButton(page).click();
  if (!unlock) return;
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Unlock' }).click();
}

export async function generateSet(page: Page, prompt: string, unlock = true): Promise<void> {
  await pressGenerate(page, prompt, unlock);
  await expect(toolbar(page)).toBeVisible({ timeout: RUN_TIMEOUT });
}

export async function exitMode(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Exit', exact: true }).click();
  await expect(toolbar(page)).toBeHidden({ timeout: RUN_TIMEOUT });
}

export async function enterSet(page: Page, prompt: string): Promise<void> {
  await page.getByRole('tab', { name: 'Projections' }).click();
  await page.locator('.saved-sets__row', { hasText: prompt }).getByRole('button', { name: 'Enter' }).click();
  await expect(toolbar(page)).toBeVisible({ timeout: RUN_TIMEOUT });
}

export async function switchToLayerMode(page: Page): Promise<void> {
  await toolbar(page).getByRole('radio', { name: 'Layer' }).click();
  await expect(toolbar(page).getByRole('radio', { name: 'Layer' })).toBeChecked();
}

// The layers (0-5) whose badge is pressed.
export const activeLayerIndexes = (page: Page): Promise<number[]> =>
  page.locator('.layer-badges__badge').evaluateAll((badges) => badges.flatMap((badge, index) => (badge.getAttribute('aria-pressed') === 'true' ? [index] : [])));

// Every field of the Generate panel as the person sees it (prompt, drop-downs, sliders), to show a failed run left them as they were.
export const panelFields = (page: Page): Promise<string[]> =>
  page
    .getByRole('region', { name: 'Generate', exact: true })
    .evaluate((panel) => [...panel.querySelectorAll<HTMLInputElement>('input,select,textarea,[role="combobox"]')].map((field) => (field.type === 'file' ? '' : field.getAttribute('role') === 'combobox' ? (field.textContent ?? '') : field.value)));

// Moves a drop-down of the Generate panel to an option other than the one it shows; false when it has no other option.
export async function pickAnotherOption(page: Page, label: string): Promise<boolean> {
  const dropdown = page.getByRole('combobox', { name: label });
  if (await dropdown.isDisabled()) return false;
  await dropdown.click();
  const others = page.getByRole('option', { selected: false });
  if ((await others.count()) === 0) {
    await page.keyboard.press('Escape');
    return false;
  }
  await others.first().click();
  return true;
}

async function canvasMiddle(page: Page): Promise<{ x: number; y: number; width: number }> {
  const box = (await viewportCanvas(page).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width };
}

// A button drag across the middle of the canvas: paints in Brush mode. With `ctrl` no button is pressed: Ctrl is held and the mouse only moves,
// which changes the active layers' weights in Layer mode (mode R11).
export async function dragAcrossModel(page: Page, options: { ctrl?: boolean; button?: 'left' | 'right'; dx?: number } = {}): Promise<void> {
  const { ctrl = false, button = 'left', dx = 100 } = options;
  const middle = await canvasMiddle(page);
  if (ctrl) await page.keyboard.down('Control');
  await page.mouse.move(middle.x - dx / 2, middle.y);
  if (!ctrl) await page.mouse.down({ button });
  await page.mouse.move(middle.x + dx / 2, middle.y, { steps: 12 });
  if (!ctrl) await page.mouse.up({ button });
  if (ctrl) await page.keyboard.up('Control');
}

export const paintStroke = (page: Page): Promise<void> => dragAcrossModel(page);
