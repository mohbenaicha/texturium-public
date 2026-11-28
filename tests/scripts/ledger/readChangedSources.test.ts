// The git behaviour of readChangedSources is exercised through runLedgerCheck.test.ts.
import { describe, expect, it } from 'vitest';
import { isSourcePath } from '../../../scripts/ledger/readChangedSources';

describe('tooling/ledger-check isSourcePath', () => {
  it('R6 accepts script and shader files under src and scripts', () => {
    for (const file of ['src/a.ts', 'src/a/b.tsx', 'scripts/a.mjs', 'scripts/a.js', 'src/a.frag.glsl']) {
      expect(isSourcePath(file), file).toBe(true);
    }
  });

  it('R6 rejects tests, declarations, other types and other folders', () => {
    for (const file of ['src/a.test.ts', 'src/a.spec.tsx', 'src/a.d.ts', 'src/a.css', 'tests/a.ts', 'tools/src/a.ts']) {
      expect(isSourcePath(file), file).toBe(false);
    }
  });
});
