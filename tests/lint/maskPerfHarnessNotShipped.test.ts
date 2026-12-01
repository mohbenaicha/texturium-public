import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const src = path.resolve(__dirname, '../../src');

function listSources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return listSources(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

describe('mask-bake-session R2 the timing harness is development only', () => {
  it('mask-bake-session R2 nothing under src/ imports the harness or anything from tests/', () => {
    const importing = listSources(src).filter((file) => /from\s+['"][^'"]*(tests\/|maskReleaseTiming)/.test(readFileSync(file, 'utf8')));
    expect(importing).toEqual([]);
  });
});
