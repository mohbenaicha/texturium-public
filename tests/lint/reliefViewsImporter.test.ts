import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE_ROOT = path.resolve('src');

// The files under src/ that name the flag in an import or export-from statement.
function listReliefFlagImporters(): string[] {
  const files = (readdirSync(SOURCE_ROOT, { recursive: true }) as string[]).filter((file) => /\.tsx?$/.test(file));
  return files
    .filter((file) => /\b(import|export)\s[^;]*\bRELIEF_VIEWS\b[^;]*\bfrom\b/.test(readFileSync(path.join(SOURCE_ROOT, file), 'utf8')))
    .map((file) => file.split(path.sep).join('/'));
}

describe('the bas-relief flag (bas-relief R1)', () => {
  it('TestR1_only_camera_selection_imports_the_flag_so_stored_sets_reproject_whatever_it_says', () => {
    expect(listReliefFlagImporters()).toEqual(['projection/engine/rig/chooseCameras.ts']);
  });
});
