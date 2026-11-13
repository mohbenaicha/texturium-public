import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..', '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

describe('page icons (branding R2)', () => {
  it('R2 the projection page links its own small logo and not the material one', () => {
    const html = read('index.html');
    expect(html).toMatch(/<link[^>]+rel="icon"[^>]+texturium-logo-small\.png/);
    expect(html).not.toContain('pbrtopia');
  });

  it('R2 the material page links its own small logo and not the projection one', () => {
    const html = read('src/materialgen/entry/index.html');
    expect(html).toMatch(/<link[^>]+rel="icon"[^>]+pbrtopia-logo-small\.png/);
    expect(html).not.toContain('texturium');
  });

  it('R2 the linked files exist', () => {
    for (const path of ['src/brand/texturium-logo-small.png', 'src/brand/texturium-logo.png', 'src/materialgen/brand/pbrtopia-logo-small.png', 'src/materialgen/brand/pbrtopia-logo.png']) {
      expect(existsSync(join(root, path)), path).toBe(true);
    }
  });
});

describe('desktop icons (branding R3)', () => {
  const iconsOf = (path: string): string[] => JSON.parse(read(path)).bundle.icon;

  it('R3 the projection config names icons under icons/ and the material config its own under icons-mat/', () => {
    expect(iconsOf('src-tauri/tauri.conf.json').every((p) => p.startsWith('icons/'))).toBe(true);
    expect(iconsOf('src-tauri/tauri.mat.conf.json').every((p) => p.startsWith('icons-mat/'))).toBe(true);
  });

  it('R3 every named icon file exists, and each config has an .ico for the exe', () => {
    for (const config of ['src-tauri/tauri.conf.json', 'src-tauri/tauri.mat.conf.json']) {
      const icons = iconsOf(config);
      expect(icons.some((p) => p.endsWith('.ico')), config).toBe(true);
      for (const p of icons) expect(existsSync(join(root, 'src-tauri', p)), p).toBe(true);
    }
  });

  it('R3 the two apps do not share an icon file', () => {
    const projection = new Set(iconsOf('src-tauri/tauri.conf.json'));
    expect(iconsOf('src-tauri/tauri.mat.conf.json').some((p) => projection.has(p))).toBe(false);
  });
});

describe('each app mounts its own corner logo (branding R1)', () => {
  it('R1 the projection entry draws the texturium logo and the material entry the pbrtopia logo', () => {
    const projection = read('src/app/startApp.tsx');
    const material = read('src/materialgen/app/startMaterialApp.tsx');
    expect(projection).toContain('<BrandMark src={texturiumLogoUrl} />');
    expect(projection).not.toContain('pbrtopia');
    expect(material).toContain('<BrandMark src={pbrtopiaLogoUrl} />');
    expect(material).not.toContain('texturium');
  });

  it('R1 the brand barrel points each url at its own wide file', () => {
    expect(read('src/brand/index.ts')).toMatch(/texturiumLogoUrl[^\n]+texturium-logo\.png/);
    expect(read('src/materialgen/brand/index.ts')).toMatch(/pbrtopiaLogoUrl[^\n]+pbrtopia-logo\.png/);
  });
});
