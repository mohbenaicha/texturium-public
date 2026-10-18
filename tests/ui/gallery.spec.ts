import { expect, test, type Page } from '@playwright/test';

// Palette from specs/app/viewport-layout/spec.md R2, as the browser reports it.
const PAGE_BG = 'rgb(10, 10, 11)';
const INPUT_BG = 'rgb(23, 23, 26)';
const BUTTON_BG = 'rgb(33, 33, 37)';
const HOVER_BG = 'rgb(43, 43, 48)';
const ACCENT = 'rgb(240, 138, 36)';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/ui/gallery.html');
  await expect(page.getByRole('button', { name: 'Secondary' })).toBeVisible();
});

const style = (page: Page, selector: string, property: string): Promise<string> =>
  page.locator(selector).first().evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property);

test.describe('ui-kit gallery', () => {
  test('R2 the page and the filled controls use the palette', async ({ page }) => {
    expect(await style(page, 'body', 'background-color')).toBe(PAGE_BG);
    expect(await style(page, '.ui-button[data-variant="secondary"]', 'background-color')).toBe(BUTTON_BG);
    expect(await style(page, '.ui-text-input', 'background-color')).toBe(INPUT_BG);
    expect(await style(page, '.ui-select__box', 'background-color')).toBe(INPUT_BG);
  });

  test('R1 no control draws a border, and only the primary buttons and the chosen segments are orange', async ({ page }) => {
    const report = await page.evaluate((accent) => {
      const controls = Array.from(document.querySelectorAll('button, input:not([type=range]), [role=combobox]'));
      const bordered = controls.filter((element) => parseFloat(getComputedStyle(element).borderTopWidth) > 0).map((element) => element.outerHTML.slice(0, 60));
      const orange = controls.filter((element) => getComputedStyle(element).backgroundColor === accent).map((element) => (element.textContent ?? '').trim());
      return { bordered, orange };
    }, ACCENT);
    expect(report.bordered).toEqual([]);
    expect(report.orange.sort()).toEqual(['A', 'Generating', 'Perspective', 'Primary'].sort()); // A is the chosen segment of the disabled control
  });

  test('R22 a switch is grey when off and orange when on, dimmed when disabled, and shows the focus ring on its track from the keyboard', async ({ page }) => {
    const track = (name: string) => page.locator('label', { hasText: name }).locator('.ui-toggle__track');
    const background = (name: string) => track(name).evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(await background('Switch off')).toBe(BUTTON_BG);
    expect(await background('Switch on')).toBe(ACCENT);
    expect(await track('Switch disabled').evaluate((element) => Number(getComputedStyle(element.closest('label')!).opacity))).toBeLessThan(0.6);
    await page.getByText('Switch off').click();
    await expect.poll(() => background('Switch off')).toBe(ACCENT);
    await page.getByRole('switch', { name: 'Switch off' }).focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    expect(await track('Switch off').evaluate((element) => { const style = getComputedStyle(element); return { style: style.outlineStyle, width: style.outlineWidth, color: style.outlineColor }; })).toEqual({ style: 'solid', width: '2px', color: ACCENT });
  });

  test('R22 a button shows hover, and a keyboard focus ring in the accent colour', async ({ page }) => {
    const secondary = page.getByRole('button', { name: 'Secondary' });
    await secondary.hover();
    await expect.poll(() => secondary.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(HOVER_BG);
    await page.mouse.move(0, 0);
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => {
      const computed = getComputedStyle(document.activeElement!);
      return { style: computed.outlineStyle, width: computed.outlineWidth, color: computed.outlineColor };
    });
    expect(focused).toEqual({ style: 'solid', width: '2px', color: ACCENT });
  });

  test('R22 disabled, loading and error states look different from the default', async ({ page }) => {
    const disabled = page.getByRole('button', { name: 'Disabled' });
    expect(await disabled.evaluate((element) => getComputedStyle(element).cursor)).toBe('not-allowed');
    expect(Number(await disabled.evaluate((element) => getComputedStyle(element).opacity))).toBeLessThan(1);
    await expect(page.getByRole('button', { name: 'Generating' })).toHaveAttribute('aria-busy', 'true');
    const failing = page.getByLabel('Password');
    expect(await failing.evaluate((element) => getComputedStyle(element).boxShadow)).not.toBe('none');
    await expect(page.getByText('Too short')).toBeVisible();
  });

  test('R22 the select list opens, picks with the mouse and closes', async ({ page }) => {
    const box = page.getByRole('combobox', { name: 'Prompt enhancer model' });
    await box.click();
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.getByRole('option', { name: 'gpt-5-mini' }).click();
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(box).toContainText('gpt-5-mini');
  });

  test('R22 the settings popover and the dialog open and close with the keyboard', async ({ page }) => {
    await page.getByRole('button', { name: 'Viewport settings' }).click();
    await expect(page.getByRole('dialog', { name: 'Viewport settings' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Viewport settings' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Open dialog' }).click();
    const dialog = page.getByRole('dialog', { name: 'Unlock keys' });
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => document.activeElement?.closest('[role=dialog]') !== null)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Open dialog' })).toBeFocused();
  });

  test('R1 the dialog and panels follow the shape rules: sharp panels, rounded dialog', async ({ page }) => {
    expect(await style(page, 'section', 'border-radius')).toBe('0px');
    await page.getByRole('button', { name: 'Open dialog' }).click();
    expect(await style(page, '.ui-dialog', 'border-radius')).toBe('14px');
  });
});
