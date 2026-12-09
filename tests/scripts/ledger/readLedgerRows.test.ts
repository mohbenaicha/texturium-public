import { describe, expect, it } from 'vitest';
import { readLedgerRows } from '../../../scripts/ledger/readLedgerRows';

const LEDGER = `
| requirement | design unit | time budget |
|---|---|---|
| R1 | lister | O(n) |

| function | requirement | time | space | test | code | own check | Sonnet review |
|---|---|---|---|---|---|---|---|
| \`src/a.ts#run\` | R1 | O(n), n = faces | O(1) \\| none on GPU | a.test.ts | \`0123abcd\` | x | |
`;

describe('tooling/ledger-check readLedgerRows', () => {
  it('R7 reads function rows only, keeping escaped pipes inside a cell', () => {
    expect(readLedgerRows(LEDGER, 'specs/x/ledger.md')).toEqual([
      {
        ledger: 'specs/x/ledger.md', key: 'src/a.ts#run', requirement: 'R1', time: 'O(n), n = faces',
        space: 'O(1) | none on GPU', test: 'a.test.ts', fingerprint: '0123abcd', ownCheck: 'x', sonnetReview: '',
      },
    ]);
  });
});
