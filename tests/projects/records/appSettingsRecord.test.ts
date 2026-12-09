import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS, readAppSettings } from '../../../src/projects/records/appSettingsRecord';

const catalog = { fetchedAt: '2026-10-18T09:00:00.000Z', gemini: [{ id: 'gemini-3-pro-image', role: 'image' }], openai: [] };

describe('app settings record', () => {
  it('R5 anything missing or not an object gives the defaults', () => {
    for (const raw of [undefined, null, 'text', 5, [], {}]) expect(readAppSettings(raw), String(raw)).toEqual(DEFAULT_APP_SETTINGS);
    expect(DEFAULT_APP_SETTINGS).toEqual({ schemaVersion: 1, lastOpenProjectId: null, enhancer: null, enhancerImageMaxPx: 1024, referenceImageMaxPx: 1024, catalog: null, viewport: {}, panels: { leftPx: null, rightPx: null }, maskOverlayOpacity: 0.5, customSetups: [] });
  });

  it('settings R14 the enhancer image size reads 512, 1024 or 2048 and anything else as 1024', () => {
    for (const size of [512, 1024, 2048]) expect(readAppSettings({ enhancerImageMaxPx: size }).enhancerImageMaxPx).toBe(size);
    for (const bad of [0, 768, '1024', null, undefined, 4096]) expect(readAppSettings({ enhancerImageMaxPx: bad }).enhancerImageMaxPx, String(bad)).toBe(1024);
  });

  it('settings R14 the reference image size reads 512, 1024, 2048 or null (Original) and anything else as 1024', () => {
    for (const size of [512, 1024, 2048]) expect(readAppSettings({ referenceImageMaxPx: size }).referenceImageMaxPx).toBe(size);
    for (const bad of [0, 768, '1024', undefined, 4096]) expect(readAppSettings({ referenceImageMaxPx: bad }).referenceImageMaxPx, String(bad)).toBe(1024);
    expect(readAppSettings({ referenceImageMaxPx: null }).referenceImageMaxPx).toBeNull();
  });

  it('R5 a complete record reads back equal', () => {
    const full = {
      schemaVersion: 1,
      lastOpenProjectId: 'p1',
      enhancer: { provider: 'openai', modelId: 'gpt-5' },
      enhancerImageMaxPx: 512,
      referenceImageMaxPx: 2048,
      catalog,
      viewport: { hdri: 'studio', wireframe: true },
      panels: { leftPx: 320, rightPx: 300 },
      maskOverlayOpacity: 0.8,
      customSetups: [],
    };
    expect(readAppSettings(full)).toEqual(full);
  });

  it('viewport-layout R25 a panel width that is not a finite number reads as the default, and the other width is kept', () => {
    expect(readAppSettings({ panels: { leftPx: '300', rightPx: 288 } }).panels).toEqual({ leftPx: null, rightPx: 288 });
    expect(readAppSettings({ panels: { leftPx: Number.NaN, rightPx: Number.POSITIVE_INFINITY } }).panels).toEqual({ leftPx: null, rightPx: null });
    expect(readAppSettings({ panels: 'wide' }).panels).toEqual({ leftPx: null, rightPx: null });
  });

  it('R5 each wrong part falls back to its own default and the rest is kept', () => {
    const read = readAppSettings({
      lastOpenProjectId: 42,
      enhancer: { provider: 'nobody', modelId: 'x' },
      catalog: { fetchedAt: 'never', gemini: [], openai: [] },
      viewport: 'wide',
      panels: 7,
    });
    expect(read).toEqual(DEFAULT_APP_SETTINGS);
    expect(readAppSettings({ lastOpenProjectId: 'p9', enhancer: 'bad' })).toEqual({ ...DEFAULT_APP_SETTINGS, lastOpenProjectId: 'p9' });
    expect(readAppSettings({ lastOpenProjectId: '' }).lastOpenProjectId).toBeNull();
    expect(readAppSettings({ enhancer: { provider: 'gemini', modelId: '' } }).enhancer).toBeNull();
  });

  it('R5 catalog entries that are not objects are dropped, and a catalog with bad lists is dropped whole', () => {
    expect(readAppSettings({ catalog: { ...catalog, gemini: [{ id: 'a' }, 7, null, 'x'] } }).catalog?.gemini).toEqual([{ id: 'a' }]);
    expect(readAppSettings({ catalog: { ...catalog, openai: 'none' } }).catalog).toBeNull();
  });

  it('R5 unknown fields are dropped', () => {
    const read = readAppSettings({ lastOpenProjectId: 'p1', apiKey: 'secret', future: { a: 1 } });
    expect(read).not.toHaveProperty('apiKey');
    expect(read).not.toHaveProperty('future');
  });

  it('R5 the viewport part is kept as stored, copied so changing the result does not change the input', () => {
    const input = { viewport: { hdri: 'studio', mapAdjust: { metalStrength: 2 } } };
    const read = readAppSettings(input);
    expect(read.viewport).toEqual(input.viewport);
    (read.viewport as Record<string, unknown>)['hdri'] = 'other';
    expect(input.viewport.hdri).toBe('studio');
  });
});

describe('the app-wide saved setups (custom-cameras R5)', () => {
  const settings = { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' };
  const good = (name: string, camera: number) => ({ name, plan: { sheets: [{ cameras: [camera], settings }], aux: null } });

  it('custom-cameras R5 stored setups read back equal, and there are none by default', () => {
    expect(DEFAULT_APP_SETTINGS.customSetups).toEqual([]);
    expect(readAppSettings({ customSetups: [good('a', 0), good('b', 1)] }).customSetups).toEqual([good('a', 0), good('b', 1)]);
  });

  it('custom-cameras R5 an entry that does not read is left out and the others stay', () => {
    const stored = [good('a', 0), good('broken', 9), { name: '', plan: good('x', 0).plan }, null, good('b', 1)];
    expect(readAppSettings({ customSetups: stored }).customSetups).toEqual([good('a', 0), good('b', 1)]);
  });

  it('custom-cameras R5 anything but a list reads as no setups, and a name used twice keeps the later one', () => {
    for (const bad of [undefined, null, 'x', 5, {}]) expect(readAppSettings({ customSetups: bad }).customSetups, String(bad)).toEqual([]);
    expect(readAppSettings({ customSetups: [good('a', 0), good('a', 1)] }).customSetups).toEqual([good('a', 1)]);
  });
});

describe('the mask overlay opacity preference (mask-mode R18)', () => {
  it('mask-mode R18 the default is 0.5', () => {
    expect(DEFAULT_APP_SETTINGS.maskOverlayOpacity).toBe(0.5);
    expect(readAppSettings({}).maskOverlayOpacity).toBe(0.5);
  });

  it('mask-mode R18 a stored value from 0 to 1 is kept, one outside is clamped, and one that is not a number falls back to the default', () => {
    expect(readAppSettings({ maskOverlayOpacity: 0.25 }).maskOverlayOpacity).toBe(0.25);
    expect(readAppSettings({ maskOverlayOpacity: 0 }).maskOverlayOpacity).toBe(0);
    expect(readAppSettings({ maskOverlayOpacity: 7 }).maskOverlayOpacity).toBe(1);
    expect(readAppSettings({ maskOverlayOpacity: -2 }).maskOverlayOpacity).toBe(0);
    expect(readAppSettings({ maskOverlayOpacity: 'x' }).maskOverlayOpacity).toBe(0.5);
    expect(readAppSettings({ maskOverlayOpacity: Number.NaN }).maskOverlayOpacity).toBe(0.5);
  });
});
