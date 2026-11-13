import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ENTRY_FILES = ['src/app/startApp.tsx', 'src/materialgen/app/startMaterialApp.tsx', 'src/main.tsx', 'src/materialgen/entry/main.tsx'];

/** Every module path an import statement in the file names (static `from '...'` and side-effect imports), not dynamic `import()` calls. */
function staticImports(source: string): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(/^\s*(?:import|export)\s[^;]*?from\s+['"]([^'"]+)['"]/gm)) found.push(match[1]!);
  for (const match of source.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)) found.push(match[1]!);
  return found;
}

const read = (path: string): string => readFileSync(resolve(__dirname, '../..', path), 'utf8');

describe('the browser entries and desktop code (storage-backends R1)', () => {
  it('R1 no browser entry imports desktop code statically; it is loaded only through a dynamic import', () => {
    for (const file of ENTRY_FILES) {
      const offenders = staticImports(read(file)).filter((path) => /storage-desktop|\/desktop\//.test(path));
      expect(offenders, file).toEqual([]);
    }
  });

  it('R1 both app entries do load their desktop module with a dynamic import, behind detectDesktop', () => {
    expect(read('src/app/startApp.tsx')).toMatch(/detectDesktop\(\)[\s\S]*import\('\.\/desktop\/openDesktopProjectApp'\)/);
    expect(read('src/materialgen/app/startMaterialApp.tsx')).toMatch(/detectDesktop\(\)[\s\S]*import\('\.\/desktop\/openDesktopMaterialApp'\)/);
  });

  it('R1 detectDesktop imports nothing from Tauri or the desktop backend', () => {
    expect(staticImports(read('src/shell/backends/detectDesktop.ts'))).toEqual([]);
  });
});
